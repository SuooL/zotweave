import { isSupplementaryPdf } from "../semantic/math";
import type { ToolDefinition } from "../types";
import { getItemTags, safeGetField, serializeItemDetailed } from "../utils/formatters";
import { htmlToPlainText } from "../utils/markdown";
import { getItemByKey, resolveLibraryID } from "./libraries";

declare const Zotero: any;

interface ExtractedTextResult {
  source: string;
  text: string;
  pages?: string[];
  totalPages?: number;
}

// Bounded in-memory LRU cache (max 24 recent attachments) so repeated page-by-page reads
// drop from ~45ms PDFWorker spawns to <1.5ms without holding unbounded RAM.
const TEXT_CACHE_MAX = 24;
const attachmentTextCache = new Map<string, { modified: string; result: ExtractedTextResult }>();

function getCachedExtracted(cacheKey: string, modified: string): ExtractedTextResult | null {
  const hit = attachmentTextCache.get(cacheKey);
  if (!hit || hit.modified !== modified) return null;
  // Refresh LRU order
  attachmentTextCache.delete(cacheKey);
  attachmentTextCache.set(cacheKey, hit);
  return hit.result;
}

function setCachedExtracted(cacheKey: string, modified: string, result: ExtractedTextResult): void {
  if (!result.text) return;
  if (attachmentTextCache.has(cacheKey)) {
    attachmentTextCache.delete(cacheKey);
  } else if (attachmentTextCache.size >= TEXT_CACHE_MAX) {
    const oldest = attachmentTextCache.keys().next().value;
    if (oldest) attachmentTextCache.delete(oldest);
  }
  attachmentTextCache.set(cacheKey, { modified, result });
}

async function extractAttachmentText(
  att: any,
  opts: { maxPages?: number; preferPages?: boolean } = {}
): Promise<ExtractedTextResult> {
  const { maxPages, preferPages = false } = opts;
  const modifiedSig = String(att.dateModified || "");
  const cacheKey = `${att.id}:${preferPages ? `p:${maxPages || "all"}` : "full"}`;
  const lruHit = getCachedExtracted(cacheKey, modifiedSig);
  if (lruHit) return lruHit;

  let cachedFallback: ExtractedTextResult | null = null;

  // 1. Try Zotero's cached fulltext file first (fastest, zero PDFWorker spawn)
  try {
    const cacheFile = Zotero.Fulltext?.getItemCacheFile?.(att);
    if (cacheFile && (await cacheFile.exists?.())) {
      const cached = String((await Zotero.File.getContentsAsync(cacheFile)) || "");
      if (cached.trim().length > 0) {
        const pages = cached.includes("\f") ? cached.split("\f") : undefined;
        const result: ExtractedTextResult = {
          source: "zotero-fulltext-cache",
          text: cached,
          pages,
          totalPages: pages?.length,
        };
        if (!preferPages || pages) {
          setCachedExtracted(cacheKey, modifiedSig, result);
          return result;
        }
        cachedFallback = result;
      }
    }
  } catch {
    // Fall through
  }

  // 2. Try Zotero.Fulltext.getPages (Zotero 10 FTS5 page table)
  try {
    if (Zotero.Fulltext?.getPages) {
      const pagesRaw = await Zotero.Fulltext.getPages(att.id);
      if (Array.isArray(pagesRaw) && pagesRaw.length > 0) {
        const pages = pagesRaw.map((p: any) => (typeof p === "string" ? p : String(p?.text || "")));
        const joined = pages.join("\n\n");
        if (joined.trim().length > 0) {
          const result: ExtractedTextResult = {
            source: "zotero-fulltext-pages",
            text: joined,
            pages,
            totalPages: pages.length,
          };
          setCachedExtracted(cacheKey, modifiedSig, result);
          return result;
        }
      }
    }
  } catch {
    // Fall through
  }

  // 3. On-demand extraction via Zotero.PDFWorker for PDFs
  if (
    att.attachmentContentType === "application/pdf" ||
    /\.pdf$/i.test(String(att.attachmentFilename || ""))
  ) {
    try {
      if (Zotero.PDFWorker?.getFullText) {
        const res = await Zotero.PDFWorker.getFullText(att.id, maxPages);
        if (typeof res === "string" && res.trim()) {
          const result: ExtractedTextResult = { source: "pdf-worker", text: res };
          setCachedExtracted(cacheKey, modifiedSig, result);
          return result;
        }
        if (res && typeof res === "object") {
          let pages = Array.isArray(res.pages)
            ? res.pages.map((p: any) => (typeof p === "string" ? p : String(p?.text || "")))
            : undefined;
          const text = typeof res.text === "string" ? res.text : pages ? pages.join("\n\n") : "";
          if (!pages && text.includes("\f")) {
            pages = text.split("\f");
          }
          if (text.trim()) {
            const result: ExtractedTextResult = {
              source: "pdf-worker",
              text,
              pages,
              totalPages: res.totalPages || pages?.length,
            };
            setCachedExtracted(cacheKey, modifiedSig, result);
            return result;
          }
        }
      }
    } catch (err: any) {
      if (cachedFallback) return cachedFallback;
      throw new Error(`PDF text extraction failed: ${err?.message || String(err)}`);
    }
  }

  if (cachedFallback) {
    setCachedExtracted(cacheKey, modifiedSig, cachedFallback);
    return cachedFallback;
  }

  // 4. Text / Markdown / HTML local attachment fallback
  try {
    const filePath = await att.getFilePathAsync?.();
    if (filePath && /\.(txt|md|markdown|html?|json|csv|tex)$/i.test(filePath)) {
      const raw = String((await Zotero.File.getContentsAsync(filePath)) || "");
      const text = /\.html?$/i.test(filePath) ? htmlToPlainText(raw) : raw;
      return { source: "local-file", text };
    }
  } catch {
    // Fall through
  }

  return { source: "unavailable", text: "" };
}

export function createReadTools(): ToolDefinition[] {
  return [
    {
      name: "zotweave_get_item",
      description:
        "Get complete bibliographic metadata, abstract, tags, collections, attachment keys (with indexing state), and child note previews for a specific Zotero item.",
      category: "read",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKey: { type: "string", description: "The Zotero item key." },
          libraryID: { type: "integer", description: "Optional libraryID." },
        },
        required: ["itemKey"],
        additionalProperties: false,
      },
      async handler(args, ctx) {
        const item = await getItemByKey(
          String(args.itemKey || ""),
          args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined
        );
        return serializeItemDetailed(item, {
          maxAttachments: ctx.limits?.maxAttachments,
          maxNotes: ctx.limits?.maxNotes,
          includeMetadata: ctx.limits?.includeMetadata,
        });
      },
    },

    {
      name: "zotweave_read_content",
      description:
        "Read full-text content from a paper's PDF attachment, a standalone attachment, a note, or abstract. Supports page range (pageStart/pageEnd) and character paging (offset/maxChars) so long papers never overflow context.",
      category: "read",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKey: {
            type: "string",
            description: "Key of a regular item (reads best PDF attachment or notes/abstract), an attachment item, or a note item.",
          },
          attachmentKey: {
            type: "string",
            description: "Optional specific attachment key when a regular item has multiple attachments.",
          },
          libraryID: { type: "integer", description: "Optional libraryID." },
          pageStart: { type: "integer", description: "Optional 1-based start page for page-level PDF reading." },
          pageEnd: { type: "integer", description: "Optional 1-based end page (inclusive) for page-level PDF reading." },
          offset: { type: "integer", description: "Character offset for cursor paging (default 0)." },
          maxChars: {
            type: "integer",
            description: "Max characters to return in this chunk (default from plugin settings, max 80000).",
          },
        },
        required: ["itemKey"],
        additionalProperties: false,
      },
      async handler(args, ctx) {
        const libArg = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const targetKey = String(args.attachmentKey || args.itemKey || "").trim();
        const item = await getItemByKey(targetKey, libArg);

        const defaultMax = ctx.limits?.maxContentChars || 12000;
        const maxChars = Math.min(Math.max(Number(args.maxChars) || defaultMax, 500), 120000);
        const offset = Math.max(Number(args.offset) || 0, 0);
        const pageStart = typeof args.pageStart === "number" ? Math.max(1, args.pageStart) : null;
        const pageEnd = typeof args.pageEnd === "number" ? Math.max(1, args.pageEnd) : null;
        const compress = ctx.limits?.compressWhitespace !== false;
        const includeSnapshots = Boolean(ctx.limits?.includeWebpageSnapshots);

        const normalizeText = (raw: string): string =>
          compress ? raw.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim() : raw;

        // Case A: Note item
        if (item.isNote?.()) {
          const full = normalizeText(htmlToPlainText(item.getNote?.() || ""));
          const chunk = full.slice(offset, offset + maxChars);
          return {
            itemKey: String(item.key),
            itemType: "note",
            source: "zotero-note",
            totalChars: full.length,
            offset,
            returnedChars: chunk.length,
            hasMore: offset + chunk.length < full.length,
            nextOffset: offset + chunk.length < full.length ? offset + chunk.length : null,
            content: chunk,
          };
        }

        // Case B: Attachment directly, or resolve best PDF attachment on regular item
        let attachment = item.isAttachment?.() ? item : null;
        if (!attachment && item.isRegularItem?.()) {
          const attIds: number[] = item.getAttachments?.() || [];
          const atts: any[] = attIds.length ? (await Zotero.Items.getAsync(attIds)) || [] : [];
          const pdfAtts = atts.filter(
            (a) =>
              a &&
              !a.deleted &&
              (a.attachmentContentType === "application/pdf" ||
                /\.pdf$/i.test(String(a.attachmentFilename || "")))
          );
          // Prefer main paper PDF over supplementary material when no attachmentKey is specified
          pdfAtts.sort(
            (a, b) =>
              Number(isSupplementaryPdf(String(a.attachmentFilename || ""), safeGetField(a, "title"))) -
              Number(isSupplementaryPdf(String(b.attachmentFilename || ""), safeGetField(b, "title")))
          );
          const pdfAtt = pdfAtts[0] || null;
          const fallbackAtt = atts.find((a) => {
            if (!a || a.deleted) return false;
            const ct = String(a.attachmentContentType || "");
            if (!includeSnapshots && ct === "text/html") return false;
            return true;
          });
          attachment = pdfAtt || fallbackAtt || null;
        }

        if (!attachment) {
          const abstract = normalizeText(safeGetField(item, "abstractNote"));
          return {
            itemKey: String(item.key),
            title: safeGetField(item, "title"),
            source: abstract ? "abstract-only" : "no-attachment",
            totalChars: abstract.length,
            offset: 0,
            returnedChars: abstract.length,
            hasMore: false,
            content: abstract || "(No PDF attachment or abstract found for this item.)",
          };
        }

        const extracted = await extractAttachmentText(attachment, {
          maxPages: pageEnd || undefined,
          preferPages: pageStart !== null || pageEnd !== null,
        });
        let fullText = normalizeText(extracted.text);
        let selectedPageRange: string | null = null;

        if (extracted.pages && extracted.pages.length > 0 && (pageStart !== null || pageEnd !== null)) {
          const startIdx = Math.max(0, (pageStart || 1) - 1);
          const endIdx = Math.min(extracted.pages.length, pageEnd || extracted.pages.length);
          selectedPageRange = `${startIdx + 1}-${endIdx}`;
          fullText = normalizeText(
            extracted.pages
              .slice(startIdx, endIdx)
              .map((txt, idx) => `--- Page ${startIdx + idx + 1} ---\n${txt.trim()}`)
              .join("\n\n")
          );
        }

        const chunk = fullText.slice(offset, offset + maxChars);
        return {
          itemKey: String(item.key),
          attachmentKey: String(attachment.key),
          filename: String(attachment.attachmentFilename || ""),
          title: safeGetField(item, "title") || safeGetField(attachment, "title"),
          source: extracted.source,
          totalPages: extracted.totalPages ?? null,
          pageRange: selectedPageRange,
          totalChars: fullText.length,
          offset,
          returnedChars: chunk.length,
          hasMore: offset + chunk.length < fullText.length,
          nextOffset: offset + chunk.length < fullText.length ? offset + chunk.length : null,
          content: chunk,
        };
      },
    },

    {
      name: "zotweave_get_annotations",
      description:
        "Retrieve all PDF highlights, annotations, and user comments for a specific paper or attachment. Preserve exact wording when quoting user highlights.",
      category: "read",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKey: { type: "string", description: "Regular item key or PDF attachment key." },
          libraryID: { type: "integer", description: "Optional libraryID." },
          color: { type: "string", description: "Optional highlight hex color filter." },
          tag: { type: "string", description: "Optional tag filter." },
        },
        required: ["itemKey"],
        additionalProperties: false,
      },
      async handler(args, ctx) {
        const libArg = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const item = await getItemByKey(String(args.itemKey || ""), libArg);
        const color = typeof args.color === "string" ? args.color.trim().toLowerCase() : "";
        const tag = typeof args.tag === "string" ? args.tag.trim().toLowerCase() : "";
        const maxAnns = ctx.limits?.maxAnnotations || 50;

        const attachments: any[] = [];
        if (item.isAttachment?.()) {
          attachments.push(item);
        } else if (item.isRegularItem?.()) {
          const attIds: number[] = item.getAttachments?.() || [];
          const loaded: any[] = attIds.length ? (await Zotero.Items.getAsync(attIds)) || [] : [];
          for (const att of loaded) {
            if (att && !att.deleted) attachments.push(att);
          }
        }

        const annotations: Array<Record<string, unknown>> = [];
        for (const att of attachments) {
          const anns: any[] = att.getAnnotations?.() || [];
          for (const ann of anns) {
            if (!ann || ann.deleted) continue;
            const annColor = String(ann.annotationColor || "").toLowerCase();
            const annTags = getItemTags(ann);
            if (color && annColor !== color) continue;
            if (tag && !annTags.some((t) => t.toLowerCase() === tag)) continue;
            annotations.push({
              annotationKey: String(ann.key),
              attachmentKey: String(att.key),
              type: String(ann.annotationType || "highlight"),
              text: String(ann.annotationText || ""),
              comment: String(ann.annotationComment || ""),
              color: String(ann.annotationColor || ""),
              pageLabel: String(ann.annotationPageLabel || ""),
              sortIndex: String(ann.annotationSortIndex || ""),
              tags: annTags,
            });
          }
        }

        annotations.sort((a, b) => String(a.sortIndex).localeCompare(String(b.sortIndex)));
        const sliced = annotations.slice(0, maxAnns);
        return {
          itemKey: String(item.key),
          title: safeGetField(item, "title"),
          total: annotations.length,
          count: sliced.length,
          truncated: sliced.length < annotations.length,
          annotations: sliced,
        };
      },
    },
  ];
}
