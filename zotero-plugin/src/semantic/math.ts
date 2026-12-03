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

const REF_HEADING_RE =
  /^(?:#{1,4}\s*)?(?:(?:\d{1,2}|[IVX]{1,4}|[一二三四五六七八九十]{1,3})\s*[.、)\]]\s*|\d{1,2}\s+)?(?:references|bibliography|works\s+cited|literature\s+cited|reference\s+list|参考文献|主要参考文献|参考书目)\s*[:：]?\s*$/i;

const POST_REF_SECTION_RE =
  /^(?:#{1,4}\s*)?(?:(?:[A-Z]|\d{1,2}|[IVX]{1,4}|[一二三四五六七八九十]{1,3})\s*[.、)\]]\s*)?(?:methods|online\s+methods|star\s+methods|materials\s+and\s+methods|experimental\s+(?:section|procedures)|appendi(?:x|ces)(?:\s+[A-Z0-9].{0,40})?|supplementary\s+(?:information|materials?|methods|notes?|tables?|figures?)|extended\s+data|附录(?:\s*[A-Z0-9一二三四五六七八九十].{0,30})?|补充材料)\s*[:：]?\s*$/i;

/**
 * Strip trailing academic References / Bibliography sections from extracted PDF body text
 * to eliminate citation-list noise and save vector chunks, while preserving post-reference
 * Methods / Appendix / Supplementary sections (common in Nature/Science/ML papers).
 */
export function stripReferencesSection(rawText: string): string {
  let text = String(rawText || "").replace(/\r\n/g, "\n");
  if (text.length < 2500) return text;

  // At most 2 passes (e.g., Main References before Online Methods + Methods References at EOF).
  for (let pass = 0; pass < 2; pass += 1) {
    const minOffset = Math.max(1500, Math.floor(text.length * 0.42));
    const lines = text.split("\n");
    let offset = 0;
    let refStart = -1;
    let refHeadingEnd = -1;

    for (const line of lines) {
      const lineLen = line.length;
      const trimmed = line.trim();
      if (offset >= minOffset && trimmed.length > 0 && trimmed.length <= 48 && REF_HEADING_RE.test(trimmed)) {
        refStart = offset;
        refHeadingEnd = offset + lineLen;
        break;
      }
      offset += lineLen + 1;
    }

    if (refStart < 0) break;
    const tailLen = text.length - refHeadingEnd;
    if (tailLen < 300) break;

    // Look for a legitimate major section after the reference list (e.g., Online Methods / Appendix).
    let resumeOffset = -1;
    let scanOffset = 0;
    for (const line of lines) {
      const lineLen = line.length;
      if (scanOffset >= refHeadingEnd + 300) {
        const trimmed = line.trim();
        if (trimmed.length > 0 && trimmed.length <= 64 && POST_REF_SECTION_RE.test(trimmed)) {
          resumeOffset = scanOffset;
          break;
        }
      }
      scanOffset += lineLen + 1;
    }

    const removedLen = (resumeOffset > 0 ? resumeOffset : text.length) - refStart;
    const remainingLen = text.length - removedLen;
    // Safety guard: never drop more than 70% of the paper or leave <1200 chars.
    if (remainingLen < 1200 || removedLen > text.length * 0.7) {
      break;
    }

    text =
      resumeOffset > 0
        ? `${text.slice(0, refStart).trimEnd()}\n\n${text.slice(resumeOffset).trimStart()}`
        : text.slice(0, refStart).trimEnd();
  }

  return text;
}

/**
 * Sentence/paragraph-aware chunker supporting both Latin and CJK punctuation.
 */
export function chunkText(
  rawText: string,
  chunkChars = 1200,
  overlap = 150,
  maxChunks = 50
): string[] {
  const clean = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!clean) return [];

  const target = Math.max(200, Math.min(chunkChars, 3000));
  const stepOverlap = Math.max(0, Math.min(overlap, Math.floor(target / 2)));
  const cap = Math.max(1, Math.min(maxChunks, 200));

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

const SUPP_FILENAME_RE =
  /(?:(?:^|[_\-\s.])(?:moesm\d*|esm\d*|mmc\d+|appendix|appendices|extended[_\-\s.]data|sapp)(?:[_\-\s.\d]|$)|(?:[_\-\s.])(?:si|sm\d*)(?:[_\-\s.]|$)|^ds[_\-\s.]|data[_\-\s.]supplement|supplementary|supplemental|\bsupplement(?![a-z])|supp(?:\d+|(?=$|[_\-\s.]))|(?:补充材料|补充信息|补充数据|附加材料|附录))/i;

const SUPP_TITLE_RE =
  /(?:supplementary|supplemental|\bsupplement(?![a-z])|supporting\s+information|extended\s+data|data\s+supplement|\bappendix\b|补充材料|补充信息|补充数据|附加材料|附录)/i;

/**
 * Identify whether a PDF attachment is Supplementary Material / Appendix / Extended Data
 * across major publishers (Nature MOESM/ESM, Science _sm, Cell/Elsevier mmc, JAMA supp1,
 * JCO DS_, Oxford supplementary_data, -si, and Chinese 补充材料/附录) while avoiding false
 * positives on main-paper titles containing words like "support" or "suppression".
 */
export function isSupplementaryPdf(filename: string, title = ""): boolean {
  const base = String(filename || "")
    .replace(/^.*[\\/]/, "")
    .replace(/\.pdf$/i, "")
    .trim();
  if (base && SUPP_FILENAME_RE.test(base)) return true;

  const cleanTitle = String(title || "").trim();
  if (cleanTitle && !/^full\s*text\s*pdf$/i.test(cleanTitle) && SUPP_TITLE_RE.test(cleanTitle)) {
    return true;
  }
  return false;
}

export interface PdfTextSignature {
  length: number;
  headHash: string;
  midHash: string;
}

export function buildPdfTextSignature(text: string): PdfTextSignature {
  const norm = String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
  const len = norm.length;
  if (len < 120) {
    const h = fastHash(norm);
    return { length: len, headHash: h, midHash: h };
  }
  const headStart = Math.min(Math.floor(len * 0.05), Math.max(0, len - 320));
  const midStart = Math.min(Math.floor(len * 0.5), Math.max(0, len - 320));
  return {
    length: len,
    headHash: fastHash(norm.slice(headStart, headStart + 320)),
    midHash: fastHash(norm.slice(midStart, midStart + 320)),
  };
}

/**
 * Detect near-identical duplicate PDF attachments attached to the same Zotero item
 * (e.g., publisher original + Zotero-renamed copy of the exact same paper).
 */
export function isDuplicatePdfSignature(sig: PdfTextSignature, seen: PdfTextSignature[]): boolean {
  if (sig.length === 0) return true;
  for (const prev of seen) {
    const ratio = Math.min(sig.length, prev.length) / Math.max(sig.length, prev.length, 1);
    if (ratio >= 0.85 && (sig.headHash === prev.headHash || sig.midHash === prev.midHash)) {
      return true;
    }
  }
  return false;
}

export interface BudgetedPdfInput {
  label: string;
  attachmentKey?: string;
  isSupplementary: boolean;
  text: string;
}

/**
 * Allocate chunk budget fairly across (1) Metadata + Notes + Highlights (highest priority),
 * (2) Main PDF(s), and (3) Supplementary PDF(s) with two-way work-stealing so supplementary
 * material gets a guaranteed reserve (~25%) when present while single-PDF papers use 100%.
 */
export function buildBudgetedChunks(params: {
  headerText: string;
  pdfs: BudgetedPdfInput[];
  chunkChars?: number;
  overlap?: number;
  maxChunks?: number;
}): string[] {
  const chunkChars = Math.max(200, Math.min(params.chunkChars ?? 1200, 3000));
  const overlap = Math.max(0, Math.min(params.overlap ?? 150, Math.floor(chunkChars / 2)));
  const cap = Math.max(1, Math.min(params.maxChunks ?? 50, 200));

  const validPdfs = (params.pdfs || []).filter((p) => String(p.text || "").trim().length > 0);
  const headerCap = validPdfs.length === 0 ? cap : Math.min(cap, Math.max(4, Math.floor(cap * 0.4)));
  const headerChunks = params.headerText?.trim()
    ? chunkText(params.headerText, chunkChars, overlap, headerCap)
    : [];

  const remaining = cap - headerChunks.length;
  if (remaining <= 0 || validPdfs.length === 0) {
    return headerChunks;
  }

  let mainPdfs = validPdfs.filter((p) => !p.isSupplementary);
  let suppPdfs = validPdfs.filter((p) => p.isSupplementary);
  if (mainPdfs.length === 0) {
    mainPdfs = suppPdfs;
    suppPdfs = [];
  }

  const chunkGroup = (group: BudgetedPdfInput[], maxCount: number, tagSupp: boolean): string[] => {
    if (maxCount <= 0 || group.length === 0) return [];
    const out: string[] = [];
    const perPdfMin = Math.max(1, Math.floor(maxCount / group.length));
    const perDocChunks = group.map((p) => {
      const prefix = tagSupp
        ? `[Supplementary: ${p.label}${p.attachmentKey ? ` | attachmentKey=${p.attachmentKey}` : ""}]\n`
        : group.length > 1
        ? `[Attachment: ${p.label}]\n`
        : "";
      const bodyLimit = Math.max(200, chunkChars - prefix.length);
      const raw = chunkText(p.text, bodyLimit, Math.min(overlap, Math.floor(bodyLimit / 2)), maxCount);
      return prefix ? raw.map((c) => `${prefix}${c}`) : raw;
    });

    // Round-robin fair allocation: guarantee each doc its share, then fill remaining sequentially
    const takes = perDocChunks.map((arr) => Math.min(arr.length, perPdfMin));
    let used = takes.reduce((a, b) => a + b, 0);
    for (let i = 0; i < perDocChunks.length && used < maxCount; i += 1) {
      const extra = Math.min(perDocChunks[i].length - takes[i], maxCount - used);
      takes[i] += extra;
      used += extra;
    }
    for (let i = 0; i < perDocChunks.length; i += 1) {
      out.push(...perDocChunks[i].slice(0, takes[i]));
    }
    return out.slice(0, maxCount);
  };

  if (suppPdfs.length === 0) {
    return [...headerChunks, ...chunkGroup(mainPdfs, remaining, false)];
  }

  const allMainChunks = chunkGroup(mainPdfs, remaining, false);
  const allSuppChunks = chunkGroup(suppPdfs, remaining, true);

  // Two-way work-stealing: reserve ~25% (min 4 chunks when remaining >= 8) for supplementary PDFs
  const suppReserve =
    remaining >= 8
      ? Math.min(Math.max(4, Math.round(remaining * 0.25)), remaining - 4)
      : Math.max(1, Math.floor(remaining / 3));

  const suppMin = Math.min(allSuppChunks.length, suppReserve);
  const mainTake = Math.min(allMainChunks.length, remaining - suppMin);
  const suppTake = Math.min(allSuppChunks.length, remaining - mainTake);

  return [...headerChunks, ...allMainChunks.slice(0, mainTake), ...allSuppChunks.slice(0, suppTake)];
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
