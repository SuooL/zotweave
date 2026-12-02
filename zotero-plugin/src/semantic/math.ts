/**
 * Pure vector math, Int8 scalar quantization, language detection,
 * CJK/Latin-aware text chunking, and Reciprocal Rank Fusion (RRF).
 * Zero Zotero runtime dependencies — directly unit-testable in Node.js.
 */

export interface QuantizedVector {
  bytes: Uint8Array;
  scale: number;
  dims: number;
}

export function l2Normalize(vec: ArrayLike<number>): Float32Array {
  const n = vec.length;
  const out = new Float32Array(n);
  let sumSq = 0;
  for (let i = 0; i < n; i += 1) {
    const v = Number(vec[i]) || 0;
    out[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 1e-12) {
    const inv = 1 / norm;
    for (let i = 0; i < n; i += 1) {
      out[i] *= inv;
    }
  }
  return out;
}

/**
 * L2-normalize then scalar-quantize Float32 vector into signed Int8 (-127..127) stored in Uint8Array.
 * Cuts storage size by 75% (4 bytes -> 1 byte per dimension) with <0.3% cosine drift.
 */
export function quantizeInt8(vec: ArrayLike<number>): QuantizedVector {
  const normVec = l2Normalize(vec);
  const dims = normVec.length;
  let maxAbs = 0;
  for (let i = 0; i < dims; i += 1) {
    const a = Math.abs(normVec[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 1e-12 ? maxAbs / 127 : 1 / 127;
  const invScale = 1 / scale;
  const int8 = new Int8Array(dims);
  for (let i = 0; i < dims; i += 1) {
    const q = Math.round(normVec[i] * invScale);
    int8[i] = q > 127 ? 127 : q < -127 ? -127 : q;
  }
  return {
    bytes: new Uint8Array(int8.buffer, int8.byteOffset, int8.byteLength),
    scale,
    dims,
  };
}

export function dequantizeInt8(bytes: Uint8Array, scale: number): Float32Array {
  const int8 = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(int8.length);
  for (let i = 0; i < int8.length; i += 1) {
    out[i] = int8[i] * scale;
  }
  return out;
}

/**
 * Fast dot-product cosine similarity between a unit-normalized Float32 query vector
 * and an Int8-quantized unit-normalized stored vector.
 */
export function cosineSimilarityInt8(
  unitQuery: Float32Array,
  targetBytes: Uint8Array,
  targetScale: number
): number {
  const dims = unitQuery.length;
  if (dims === 0 || targetBytes.byteLength !== dims) return 0;
  const int8 = new Int8Array(targetBytes.buffer, targetBytes.byteOffset, targetBytes.byteLength);
  let dot = 0;
  for (let i = 0; i < dims; i += 1) {
    dot += unitQuery[i] * int8[i];
  }
  const sim = dot * targetScale;
  return sim > 1 ? 1 : sim < -1 ? -1 : sim;
}

export function averageNormalizedVectors(vectors: Array<{ bytes: Uint8Array; scale: number }>): Float32Array | null {
  if (!vectors.length) return null;
  const dims = vectors[0].bytes.byteLength;
  if (!dims) return null;
  const acc = new Float32Array(dims);
  for (const v of vectors) {
    if (v.bytes.byteLength !== dims) continue;
    const int8 = new Int8Array(v.bytes.buffer, v.bytes.byteOffset, v.bytes.byteLength);
    for (let i = 0; i < dims; i += 1) {
      acc[i] += int8[i] * v.scale;
    }
  }
  return l2Normalize(acc);
}

export function detectLang(text: string): "zh" | "en" {
  if (!text) return "en";
  const sample = text.slice(0, 600);
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
  return cjk / Math.max(sample.length, 1) >= 0.12 ? "zh" : "en";
}

/**
 * Sentence/paragraph-aware chunker supporting both Latin and CJK punctuation.
 */
export function chunkText(
  rawText: string,
  chunkChars = 700,
  overlap = 100,
  maxChunks = 24
): string[] {
  const clean = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!clean) return [];

  const target = Math.max(200, Math.min(chunkChars, 3000));
  const stepOverlap = Math.max(0, Math.min(overlap, Math.floor(target / 2)));
  const cap = Math.max(1, Math.min(maxChunks, 100));

  if (clean.length <= target) {
    return [clean];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < clean.length && chunks.length < cap) {
    let end = Math.min(clean.length, start + target);
    if (end < clean.length) {
      // Try snapping to a clean paragraph, sentence, or whitespace boundary in the last 30% of the window.
      const minBreak = start + Math.floor(target * 0.65);
      const windowSlice = clean.slice(minBreak, end);
      const paraIdx = windowSlice.lastIndexOf("\n\n");
      const sentMatch = /([。！？；.!?]\s*|\n)(?!.*[。！？；.!?]\s*|.*\n)/.exec(windowSlice);
      if (paraIdx !== -1) {
        end = minBreak + paraIdx + 2;
      } else if (sentMatch && sentMatch.index !== undefined) {
        end = minBreak + sentMatch.index + sentMatch[0].length;
      } else {
        const spaceIdx = windowSlice.lastIndexOf(" ");
        if (spaceIdx !== -1) {
          end = minBreak + spaceIdx + 1;
        }
      }
    }

    const piece = clean.slice(start, end).trim();
    if (piece.length >= 20 || chunks.length === 0) {
      chunks.push(piece);
    }

    if (end >= clean.length) break;
    const nextStart = Math.max(start + 1, end - stepOverlap);
    start = nextStart;
  }

  return chunks;
}

/**
 * Simple deterministic 32-bit FNV-1a hex hash for fast incremental change detection.
 */
export function fastHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Reciprocal Rank Fusion (RRF) for hybrid semantic + lexical (FTS5) ranking.
 */
export function rrfFuse(
  semanticKeys: string[],
  lexicalKeys: string[],
  k = 60
): Array<{ itemKey: string; score: number; semanticRank: number | null; lexicalRank: number | null }> {
  const map = new Map<
    string,
    { score: number; semanticRank: number | null; lexicalRank: number | null }
  >();

  semanticKeys.forEach((key, idx) => {
    const rank = idx + 1;
    const cur = map.get(key) || { score: 0, semanticRank: null, lexicalRank: null };
    cur.score += 1 / (k + rank);
    cur.semanticRank = rank;
    map.set(key, cur);
  });

  lexicalKeys.forEach((key, idx) => {
    const rank = idx + 1;
    const cur = map.get(key) || { score: 0, semanticRank: null, lexicalRank: null };
    cur.score += 1 / (k + rank);
    cur.lexicalRank = rank;
    map.set(key, cur);
  });

  return Array.from(map.entries())
    .map(([itemKey, v]) => ({ itemKey, ...v }))
    .sort((a, b) => b.score - a.score);
}
