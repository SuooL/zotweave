import type { SemanticConfig } from "../types.ts";

declare const Zotero: any;

interface RawHttpResponse {
  status: number;
  ok: boolean;
  text: string;
}

async function postJsonHttp(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number
): Promise<RawHttpResponse> {
  // Inside Zotero 7-10 bootstrap sandbox, Zotero.HTTP.request is always available
  // whereas Web globals like AbortController/fetch may be absent.
  if (typeof Zotero !== "undefined" && Zotero?.HTTP?.request) {
    const xhr = await Zotero.HTTP.request("POST", url, {
      headers,
      body,
      timeout: timeoutMs,
      successCodes: false,
      errorDelayMax: 0,
      anon: true,
      logBodyLength: 0,
    });
    const status = Number(xhr?.status) || 0;
    return {
      status,
      ok: status >= 200 && status < 300,
      text: String(xhr?.responseText ?? ""),
    };
  }

  // Fallback for Node.js tests / non-Zotero runtimes
  const hasAbort = typeof AbortController !== "undefined";
  const controller = hasAbort ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body,
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (timer) clearTimeout(timer);
    return {
      status: res.status,
      ok: res.ok,
      text: await res.text(),
    };
  } catch (err) {
    if (timer) clearTimeout(timer);
    throw err;
  }
}

export interface ApiUsageStats {
  totalTokens: number;
  totalRequests: number;
  totalTexts: number;
  estimatedCostUsd: number;
  rateLimitHits: number;
  sessionTokens: number;
  sessionRequests: number;
  currentRpm: number;
  currentTpm: number;
}

export interface EmbedBatchResult {
  vectors: number[][];
  dimensions: number;
  tokensUsed: number;
  endpointUsed: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  endpointUsed: string;
  model: string;
  dimensions?: number;
  latencyMs: number;
  statusCode?: number;
  error?: string;
  errorKind?: "auth" | "forbidden" | "not_found" | "rate_limit" | "server" | "network" | "config";
}

function estimateTokens(texts: string[]): number {
  let chars = 0;
  for (const t of texts) chars += t.length;
  // Conservative bilingual average (~2.5 chars/token for mixed CJK/English)
  return Math.max(1, Math.ceil(chars / 2.5));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Resolve the exact embedding endpoint URL from any user-provided baseUrl.
 * Works seamlessly for OpenAI, Ollama (/v1 or /api), vLLM, Xinference, OneAPI, SiliconFlow, and LAN servers.
 */
export function resolveEmbeddingEndpoint(baseUrl: string): {
  url: string;
  dialect: "openai" | "ollama";
} {
  const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) {
    throw new Error("Embedding API base URL is empty");
  }
  if (/\/api\/embed(?:dings)?$/i.test(clean)) {
    return { url: clean, dialect: "ollama" };
  }
  if (/\/embeddings$/i.test(clean)) {
    return { url: clean, dialect: "openai" };
  }
  if (/\/api$/i.test(clean)) {
    return { url: `${clean}/embed`, dialect: "ollama" };
  }
  return { url: `${clean}/embeddings`, dialect: "openai" };
}

function classifyHttpError(status: number, bodyText: string): {
  kind: ConnectionTestResult["errorKind"];
  message: string;
} {
  const snippet = bodyText.trim().slice(0, 260);
  if (status === 401) return { kind: "auth", message: `HTTP 401 Authentication failed — check API key. ${snippet}` };
  if (status === 403) return { kind: "forbidden", message: `HTTP 403 Forbidden — check API key permissions. ${snippet}` };
  if (status === 404) return { kind: "not_found", message: `HTTP 404 Endpoint or model not found. ${snippet}` };
  if (status === 429) return { kind: "rate_limit", message: `HTTP 429 Rate limited. ${snippet}` };
  if (status >= 500) return { kind: "server", message: `HTTP ${status} Server error. ${snippet}` };
  return { kind: "config", message: `HTTP ${status}: ${snippet || "Request rejected"}` };
}

export class EmbeddingClient {
  private getConfig: () => SemanticConfig;
  private onUsageUpdated?: (stats: ApiUsageStats) => void;
  private windowEvents: Array<{ ts: number; tokens: number }> = [];

  private stats: ApiUsageStats = {
    totalTokens: 0,
    totalRequests: 0,
    totalTexts: 0,
    estimatedCostUsd: 0,
    rateLimitHits: 0,
    sessionTokens: 0,
    sessionRequests: 0,
    currentRpm: 0,
    currentTpm: 0,
  };

  constructor(
    getConfig: () => SemanticConfig,
    initialTotals?: Partial<ApiUsageStats>,
    onUsageUpdated?: (stats: ApiUsageStats) => void
  ) {
    this.getConfig = getConfig;
    this.onUsageUpdated = onUsageUpdated;
    if (initialTotals) {
      this.stats.totalTokens = Number(initialTotals.totalTokens) || 0;
      this.stats.totalRequests = Number(initialTotals.totalRequests) || 0;
      this.stats.totalTexts = Number(initialTotals.totalTexts) || 0;
      this.stats.estimatedCostUsd = Number(initialTotals.estimatedCostUsd) || 0;
      this.stats.rateLimitHits = Number(initialTotals.rateLimitHits) || 0;
    }
  }

  public getUsageStats(): ApiUsageStats {
    this.pruneWindow();
    const currentRpm = this.windowEvents.length;
    const currentTpm = this.windowEvents.reduce((acc, e) => acc + e.tokens, 0);
    return {
      ...this.stats,
      currentRpm,
      currentTpm,
    };
  }

  public resetUsageStats(): ApiUsageStats {
    this.stats = {
      totalTokens: 0,
      totalRequests: 0,
      totalTexts: 0,
      estimatedCostUsd: 0,
      rateLimitHits: 0,
      sessionTokens: 0,
      sessionRequests: 0,
      currentRpm: 0,
      currentTpm: 0,
    };
    this.windowEvents = [];
    this.onUsageUpdated?.(this.getUsageStats());
    return this.getUsageStats();
  }

  private pruneWindow(): void {
    const cutoff = Date.now() - 60_000;
    while (this.windowEvents.length > 0 && this.windowEvents[0].ts < cutoff) {
      this.windowEvents.shift();
    }
  }

  private async waitForRateLimit(estTokens: number, cfg: SemanticConfig): Promise<void> {
    const rpm = cfg.rateLimitRpm || 0;
    const tpm = cfg.rateLimitTpm || 0;
    if (rpm <= 0 && tpm <= 0) return;

    while (true) {
      this.pruneWindow();
      const curRpm = this.windowEvents.length;
      const curTpm = this.windowEvents.reduce((sum, e) => sum + e.tokens, 0);
      const rpmExceeded = rpm > 0 && curRpm >= rpm;
      const tpmExceeded = tpm > 0 && curTpm > 0 && curTpm + estTokens > tpm;
      if (!rpmExceeded && !tpmExceeded) return;

      this.stats.rateLimitHits += 1;
      const oldest = this.windowEvents[0]?.ts || Date.now();
      const waitMs = Math.max(250, Math.min(5000, 60_000 - (Date.now() - oldest) + 100));
      await sleep(waitMs);
    }
  }

  private recordUsage(tokens: number, textCount: number, cfg: SemanticConfig): void {
    const now = Date.now();
    this.windowEvents.push({ ts: now, tokens });
    this.pruneWindow();

    const costPerM = Number(cfg.costPerMillionTokens) || 0;
    const deltaCost = costPerM > 0 ? (tokens / 1_000_000) * costPerM : 0;

    this.stats.totalTokens += tokens;
    this.stats.totalRequests += 1;
    this.stats.totalTexts += textCount;
    this.stats.estimatedCostUsd += deltaCost;
    this.stats.sessionTokens += tokens;
    this.stats.sessionRequests += 1;
    this.onUsageUpdated?.(this.getUsageStats());
  }

  public async embedTexts(
    texts: string[],
    overrideConfig?: Partial<SemanticConfig>
  ): Promise<EmbedBatchResult> {
    if (!texts.length) {
      return { vectors: [], dimensions: 0, tokensUsed: 0, endpointUsed: "" };
    }

    const cfg: SemanticConfig = { ...this.getConfig(), ...(overrideConfig || {}) };
    if (!cfg.baseUrl?.trim()) {
      throw new Error("Embedding API base URL is not configured.");
    }
    if (!cfg.model?.trim()) {
      throw new Error("Embedding model name is not configured.");
    }

    const { url, dialect } = resolveEmbeddingEndpoint(cfg.baseUrl);
    const estTokens = estimateTokens(texts);
    await this.waitForRateLimit(estTokens, cfg);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (cfg.apiKey && cfg.apiKey.trim()) {
      headers["Authorization"] = `Bearer ${cfg.apiKey.trim()}`;
    }

    const payload: Record<string, unknown> =
      dialect === "ollama"
        ? { model: cfg.model.trim(), input: texts }
        : {
            model: cfg.model.trim(),
            input: texts,
            ...(cfg.dimensions > 0 ? { dimensions: cfg.dimensions } : {}),
          };

    const timeoutMs = Math.max(5, Math.min(cfg.timeoutSec || 30, 600)) * 1000;
    const bodyStr = JSON.stringify(payload);
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await postJsonHttp(url, headers, bodyStr, timeoutMs);
        const rawText = res.text;
        if (res.status === 0) {
          throw new Error(`Network error: unable to reach ${url} (connection refused or timed out)`);
        }
        if (!res.ok) {
          const info = classifyHttpError(res.status, rawText);
          if (res.status === 429) {
            this.stats.rateLimitHits += 1;
          }
          if ((res.status === 429 || res.status >= 500) && attempt < 2) {
            await sleep(800 * Math.pow(2, attempt));
            lastError = new Error(info.message);
            continue;
          }
          const err: any = new Error(info.message);
          err.statusCode = res.status;
          err.errorKind = info.kind;
          throw err;
        }

        const json: any = JSON.parse(rawText);
        let vectors: number[][] = [];

        if (Array.isArray(json?.data)) {
          // OpenAI / SiliconFlow / vLLM / Ollama /v1/embeddings format
          const sorted = [...json.data].sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
          vectors = sorted.map((d: any) => d.embedding);
        } else if (Array.isArray(json?.embeddings)) {
          // Ollama /api/embed format
          vectors = json.embeddings;
        } else if (Array.isArray(json?.embedding)) {
          // Legacy Ollama /api/embeddings single-item format
          vectors = [json.embedding];
        } else {
          throw new Error("Unexpected embedding response format: missing 'data' or 'embeddings' array.");
        }

        if (vectors.length !== texts.length || !Array.isArray(vectors[0]) || vectors[0].length === 0) {
          throw new Error(
            `Embedding count/dimension mismatch: expected ${texts.length} non-empty vectors, got ${vectors.length}.`
          );
        }

        const tokensUsed =
          Number(json?.usage?.total_tokens || json?.usage?.prompt_tokens || json?.prompt_eval_count) ||
          estTokens;
        this.recordUsage(tokensUsed, texts.length, cfg);

        return {
          vectors,
          dimensions: vectors[0].length,
          tokensUsed,
          endpointUsed: url,
        };
      } catch (err: any) {
        if (err?.name === "AbortError" || err?.name === "TimeoutException" || /timeout/i.test(String(err?.message || ""))) {
          lastError = new Error(`Embedding request timed out after ${cfg.timeoutSec || 30}s (${url})`);
          (lastError as any).errorKind = "network";
        } else {
          lastError = err instanceof Error ? err : new Error(String(err));
        }
        if (err?.errorKind === "auth" || err?.errorKind === "forbidden" || err?.errorKind === "not_found" || err?.errorKind === "config") {
          throw lastError;
        }
        if (attempt < 2) {
          await sleep(600 * Math.pow(2, attempt));
        }
      }
    }

    throw lastError || new Error("Embedding request failed");
  }

  public async testConnection(overrideConfig?: Partial<SemanticConfig>): Promise<ConnectionTestResult> {
    const cfg: SemanticConfig = { ...this.getConfig(), ...(overrideConfig || {}) };
    const t0 = Date.now();
    let endpointUsed = "";
    try {
      endpointUsed = resolveEmbeddingEndpoint(cfg.baseUrl).url;
      const res = await this.embedTexts(["ZotWeave embedding connection check"], overrideConfig);
      return {
        ok: true,
        endpointUsed: res.endpointUsed,
        model: cfg.model,
        dimensions: res.dimensions,
        latencyMs: Date.now() - t0,
      };
    } catch (err: any) {
      return {
        ok: false,
        endpointUsed: endpointUsed || cfg.baseUrl,
        model: cfg.model,
        latencyMs: Date.now() - t0,
        statusCode: err?.statusCode,
        errorKind: err?.errorKind || "network",
        error: err?.message || String(err),
      };
    }
  }
}
