#!/usr/bin/env python3
"""
ZotWeave Local OpenAI-Compatible Embedding Server (Apple MPS / CUDA / CPU).

Zero extra dependencies beyond torch + transformers + fastapi + uvicorn.
Loads locally cached HuggingFace models (e.g. BAAI/bge-m3) with zero network
downloads, supports automatic CLS/mean pooling detection, L2 normalization,
Matryoshka dimension truncation, and Ollama-style idle auto-unload.

Usage:
  python3 scripts/local-embed-server.py --model BAAI/bge-m3 --port 11435 --idle-unload 600
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import threading
import time
from pathlib import Path
from typing import Any, List, Optional, Union

import torch
import torch.nn.functional as F
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from transformers import AutoModel, AutoTokenizer


def pick_device(requested: str) -> tuple[str, torch.dtype]:
    req = (requested or "auto").lower()
    if req == "auto":
        if torch.backends.mps.is_available():
            return "mps", torch.float16
        if torch.cuda.is_available():
            return "cuda", torch.float16
        return "cpu", torch.float32
    if req == "mps":
        return "mps", torch.float16
    if req == "cuda":
        return "cuda", torch.float16
    return "cpu", torch.float32


def resolve_local_snapshot(model_id: str) -> Optional[Path]:
    """Resolve a complete local HuggingFace snapshot directory without touching network."""
    p = Path(model_id).expanduser()
    if p.is_dir() and (p / "config.json").exists():
        return p

    hub_dir = Path(os.environ.get("HF_HUB_CACHE") or (Path.home() / ".cache/huggingface/hub"))
    repo_dir = hub_dir / f"models--{model_id.replace('/', '--')}"
    if not repo_dir.is_dir():
        return None

    snapshots_dir = repo_dir / "snapshots"
    if not snapshots_dir.is_dir():
        return None

    candidates: list[Path] = []
    ref_main = repo_dir / "refs/main"
    if ref_main.is_file():
        rev = ref_main.read_text(encoding="utf-8").strip()
        if rev:
            candidates.append(snapshots_dir / rev)

    for sub in sorted(snapshots_dir.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if sub.is_dir() and sub not in candidates:
            candidates.append(sub)

    for cand in candidates:
        has_cfg = (cand / "config.json").exists()
        has_weights = (
            (cand / "model.safetensors").exists()
            or (cand / "pytorch_model.bin").exists()
            or (cand / "model.safetensors.index.json").exists()
            or (cand / "pytorch_model.bin.index.json").exists()
        )
        if has_cfg and has_weights:
            return cand
    return None


def detect_pooling_mode(model_path: Optional[Path], model_name: str) -> str:
    if model_path is not None:
        pool_cfg = model_path / "1_Pooling/config.json"
        if pool_cfg.is_file():
            try:
                data = json.loads(pool_cfg.read_text(encoding="utf-8"))
                if data.get("pooling_mode_cls_token"):
                    return "cls"
                if data.get("pooling_mode_mean_tokens"):
                    return "mean"
            except Exception:
                pass
    low = model_name.lower()
    if "bge-" in low or "bge_" in low:
        return "cls"
    return "mean"


class EmbeddingEngine:
    def __init__(
        self,
        model_id: str,
        device: str = "auto",
        max_length: int = 1024,
        batch_size: int = 32,
        idle_unload_sec: int = 600,
        local_only: bool = True,
    ) -> None:
        self.model_id = model_id
        self.device, self.dtype = pick_device(device)
        self.max_length = max_length
        self.batch_size = batch_size
        self.idle_unload_sec = max(0, idle_unload_sec)
        self.local_only = local_only

        self._lock = threading.Lock()
        self._model: Any = None
        self._tokenizer: Any = None
        self._pooling: str = "cls"
        self._dimensions: int = 0
        self._resolved_source: str = model_id
        self._last_used: float = 0.0
        self._requests_served: int = 0
        self._texts_embedded: int = 0

        if self.idle_unload_sec > 0:
            t = threading.Thread(target=self._idle_watchdog, daemon=True)
            t.start()

    def _idle_watchdog(self) -> None:
        while True:
            time.sleep(30)
            with self._lock:
                if (
                    self._model is not None
                    and self._last_used > 0
                    and (time.monotonic() - self._last_used) >= self.idle_unload_sec
                ):
                    self._unload_locked()

    def _unload_locked(self) -> None:
        self._model = None
        self._tokenizer = None
        gc.collect()
        if self.device == "mps" and hasattr(torch, "mps"):
            try:
                torch.mps.empty_cache()
            except Exception:
                pass
        elif self.device == "cuda" and torch.cuda.is_available():
            try:
                torch.cuda.empty_cache()
            except Exception:
                pass

    def _ensure_loaded_locked(self) -> None:
        if self._model is not None and self._tokenizer is not None:
            return
        local_snap = resolve_local_snapshot(self.model_id)
        if local_snap is not None:
            source = str(local_snap)
            local_files_only = True
        else:
            if self.local_only:
                raise RuntimeError(
                    f"Model '{self.model_id}' was not found in local HuggingFace cache. "
                    "Pass --allow-download or use a cached model."
                )
            source = self.model_id
            local_files_only = False

        self._resolved_source = source
        self._pooling = detect_pooling_mode(local_snap, self.model_id)
        self._tokenizer = AutoTokenizer.from_pretrained(source, local_files_only=local_files_only)
        self._model = AutoModel.from_pretrained(
            source,
            local_files_only=local_files_only,
            dtype=self.dtype,
        )
        self._model.eval()
        self._model.to(self.device)
        self._dimensions = int(getattr(self._model.config, "hidden_size", 0) or 0)

    def warm_up(self) -> None:
        with self._lock:
            self._ensure_loaded_locked()
            self._last_used = time.monotonic()

    def embed(self, texts: List[str], dimensions: Optional[int] = None) -> tuple[List[List[float]], int]:
        if not texts:
            return [], 0

        with self._lock:
            self._ensure_loaded_locked()
            self._last_used = time.monotonic()
            all_vecs: List[List[float]] = []
            total_tokens = 0

            with torch.inference_mode():
                for start in range(0, len(texts), self.batch_size):
                    batch = texts[start : start + self.batch_size]
                    enc = self._tokenizer(
                        batch,
                        padding=True,
                        truncation=True,
                        max_length=self.max_length,
                        pad_to_multiple_of=64 if self.device == "mps" else None,
                        return_tensors="pt",
                    )
                    attn_mask = enc["attention_mask"]
                    total_tokens += int(attn_mask.sum().item())
                    enc = {k: v.to(self.device) for k, v in enc.items()}

                    out = self._model(**enc)
                    hidden = out.last_hidden_state
                    if self._pooling == "cls":
                        pooled = hidden[:, 0]
                    else:
                        mask = enc["attention_mask"].unsqueeze(-1).type_as(hidden)
                        pooled = (hidden * mask).sum(dim=1) / mask.sum(dim=1).clamp(min=1e-9)

                    pooled = pooled.float()
                    if dimensions and 0 < dimensions < pooled.shape[-1]:
                        pooled = pooled[:, :dimensions]
                    pooled = F.normalize(pooled, p=2, dim=-1)
                    all_vecs.extend(pooled.cpu().tolist())

            self._last_used = time.monotonic()
            self._requests_served += 1
            self._texts_embedded += len(texts)
            if not self._dimensions and all_vecs:
                self._dimensions = len(all_vecs[0])
            return all_vecs, total_tokens

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "status": "ok",
                "model": self.model_id,
                "source": self._resolved_source,
                "device": self.device,
                "dtype": str(self.dtype).replace("torch.", ""),
                "pooling": self._pooling,
                "loaded": self._model is not None,
                "dimensions": self._dimensions,
                "idleUnloadSec": self.idle_unload_sec,
                "requestsServed": self._requests_served,
                "textsEmbedded": self._texts_embedded,
            }


class EmbeddingRequest(BaseModel):
    input: Union[str, List[str]]
    model: Optional[str] = None
    dimensions: Optional[int] = None
    encoding_format: Optional[str] = "float"


def create_app(engine: EmbeddingEngine) -> FastAPI:
    app = FastAPI(title="ZotWeave Local Embedding Server", version="0.0.2")

    @app.get("/health")
    def health() -> dict[str, Any]:
        return engine.status()

    @app.get("/v1/models")
    def list_models() -> dict[str, Any]:
        return {
            "object": "list",
            "data": [
                {
                    "id": engine.model_id,
                    "object": "model",
                    "owned_by": "local",
                }
            ],
        }

    @app.post("/v1/embeddings")
    @app.post("/embeddings")
    def create_embeddings(req: EmbeddingRequest) -> dict[str, Any]:
        texts = [req.input] if isinstance(req.input, str) else list(req.input)
        if not texts:
            raise HTTPException(status_code=400, detail="input must not be empty")
        try:
            vectors, total_tokens = engine.embed(texts, dimensions=req.dimensions)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

        return {
            "object": "list",
            "model": req.model or engine.model_id,
            "data": [
                {"object": "embedding", "index": i, "embedding": vec}
                for i, vec in enumerate(vectors)
            ],
            "usage": {
                "prompt_tokens": total_tokens,
                "total_tokens": total_tokens,
            },
        }

    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="ZotWeave Local OpenAI-Compatible Embedding Server")
    parser.add_argument("--model", default=os.environ.get("ZOTWEAVE_EMBED_MODEL", "BAAI/bge-m3"))
    parser.add_argument("--host", default=os.environ.get("ZOTWEAVE_EMBED_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("ZOTWEAVE_EMBED_PORT", "11435")))
    parser.add_argument("--device", default=os.environ.get("ZOTWEAVE_EMBED_DEVICE", "auto"))
    parser.add_argument("--max-length", type=int, default=int(os.environ.get("ZOTWEAVE_EMBED_MAX_LENGTH", "1024")))
    parser.add_argument("--batch-size", type=int, default=int(os.environ.get("ZOTWEAVE_EMBED_BATCH_SIZE", "32")))
    parser.add_argument("--idle-unload", type=int, default=int(os.environ.get("ZOTWEAVE_EMBED_IDLE_UNLOAD", "600")))
    parser.add_argument("--warmup", action="store_true", help="Preload weights at startup")
    parser.add_argument("--allow-download", action="store_true", help="Allow HF Hub download if missing locally")
    args = parser.parse_args()

    engine = EmbeddingEngine(
        model_id=args.model,
        device=args.device,
        max_length=args.max_length,
        batch_size=args.batch_size,
        idle_unload_sec=args.idle_unload,
        local_only=not args.allow_download,
    )
    if args.warmup:
        engine.warm_up()

    app = create_app(engine)
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
