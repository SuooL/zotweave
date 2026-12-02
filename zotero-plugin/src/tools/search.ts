import type { ToolDefinition } from "../types";
import {
  computeRelevanceScore,
  extractSnippets,
  extractYear,
  getItemCreators,
  getItemTags,
  safeGetField,
  serializeItemCompact,
} from "../utils/formatters";
import { htmlToPlainText } from "../utils/markdown";
import { resolveLibraryID } from "./libraries";

declare const Zotero: any;

async function readAttachmentCachedText(att: any): Promise<string> {
  try {
    const cacheFile = Zotero.Fulltext?.getItemCacheFile?.(att);
    if (cacheFile && (await cacheFile.exists?.())) {
      return String((await Zotero.File.getContentsAsync(cacheFile)) || "");
    }
  } catch {
    // Fall through
  }
  try {
    if (Zotero.Fulltext?.getPages) {
      const pages = await Zotero.Fulltext.getPages(att.id);
      if (Array.isArray(pages)) {
        return pages.map((p: any) => (typeof p === "string" ? p : p?.text || "")).join("\n");
      }
    }
  } catch {
    // Fall through
  }
  return "";
}

export function createSearchTools(): ToolDefinition[] {
  return [
    {
      name: "zotweave_search",
      description:
        "Fast metadata search across a Zotero library with relevance ranking and structured filters (query, author, tag, collectionKey, itemType, yearFrom, yearTo). Returns compact item summaries with itemKey and citationKey. Use zotweave_get_item or zotweave_read_content for details/full text.",
      category: "search",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords, title phrase, or DOI to search." },
          author: { type: "string", description: "Filter by creator/author name substring." },
          tag: { type: "string", description: "Filter by exact tag name." },
          collectionKey: { type: "string", description: "Restrict search to a specific collection key." },
          itemType: { type: "string", description: "Optional Zotero item type (e.g. journalArticle, conferencePaper, preprint, book)." },
          yearFrom: { type: "integer", description: "Minimum publication year (inclusive)." },
          yearTo: { type: "integer", description: "Maximum publication year (inclusive)." },
          libraryID: { type: "integer", description: "Optional libraryID (defaults to user My Library)." },
          sortBy: {
            type: "string",
            enum: ["relevance", "dateAdded", "year", "title"],
            description: "Result sort order (default: relevance when query is provided, else dateAdded).",
          },
          limit: { type: "integer", description: "Max items to return (default 15, max 50)." },
          offset: { type: "integer", description: "Pagination offset (default 0)." },
        },
        additionalProperties: false,
      },
      async handler(args, ctx) {
        const libraryID = resolveLibraryID(args.libraryID);
        const query = typeof args.query === "string" ? args.query.trim() : "";
        const author = typeof args.author === "string" ? args.author.trim() : "";
        const tag = typeof args.tag === "string" ? args.tag.trim() : "";
        const collectionKey = typeof args.collectionKey === "string" ? args.collectionKey.trim() : "";
        const itemType = typeof args.itemType === "string" ? args.itemType.trim() : "";
        const yearFrom = typeof args.yearFrom === "number" ? args.yearFrom : null;
        const yearTo = typeof args.yearTo === "number" ? args.yearTo : null;
        const defaultLimit = ctx.limits?.defaultSearchLimit || 15;
        const limit = Math.min(Math.max(Number(args.limit) || defaultLimit, 1), 100);
        const offset = Math.max(Number(args.offset) || 0, 0);
        const sortBy = typeof args.sortBy === "string" ? args.sortBy : query ? "relevance" : "dateAdded";

        const s = new Zotero.Search({ libraryID });
        s.addCondition("deleted", "false");
        if (itemType) {
          s.addCondition("itemType", "is", itemType);
        } else {
          s.addCondition("itemType", "isNot", "attachment");
          s.addCondition("itemType", "isNot", "note");
          s.addCondition("itemType", "isNot", "annotation");
        }

        if (collectionKey) {
          s.addCondition("collection", "is", collectionKey);
        }
        if (tag) {
          s.addCondition("tag", "is", tag);
        }
        if (author) {
          s.addCondition("creator", "contains", author);
        }
        if (query) {
          s.addCondition("quicksearch-titleCreatorYear", "contains", query);
        }

        let itemIDs: number[] = await s.search();

        // If titleCreatorYear returned nothing for a query, broaden to quicksearch-fields (includes abstract/DOI/tags).
        if (query && itemIDs.length === 0) {
          const s2 = new Zotero.Search({ libraryID });
          s2.addCondition("deleted", "false");
          if (itemType) {
            s2.addCondition("itemType", "is", itemType);
          } else {
            s2.addCondition("itemType", "isNot", "attachment");
            s2.addCondition("itemType", "isNot", "note");
            s2.addCondition("itemType", "isNot", "annotation");
          }
          if (collectionKey) s2.addCondition("collection", "is", collectionKey);
          if (tag) s2.addCondition("tag", "is", tag);
          if (author) s2.addCondition("creator", "contains", author);
          s2.addCondition("quicksearch-fields", "contains", query);
          itemIDs = await s2.search();
        }

        const rawItems: any[] = await Zotero.Items.getAsync(itemIDs);

        // Score & filter using lightweight field reads FIRST; only run full serializeItemCompact()
        // on the final sliced page (avoids O(N) attachment/note/collection/BBT lookups on discarded items).
        const candidates: Array<{
          item: any;
          title: string;
          dateAdded: string;
          yrNum: number | null;
          score: number;
        }> = [];

        for (const item of rawItems) {
          if (!item || item.deleted) continue;
          const dateStr = safeGetField(item, "date");
          const yrStr = extractYear(dateStr);
          const yrNum = yrStr ? parseInt(yrStr, 10) : null;
          if (yearFrom !== null && (yrNum === null || yrNum < yearFrom)) continue;
          if (yearTo !== null && (yrNum === null || yrNum > yearTo)) continue;

          const title = safeGetField(item, "title");
          let score = 1;
          if (query) {
            score = computeRelevanceScore(
              {
                title,
                creators: getItemCreators(item),
                abstract: safeGetField(item, "abstractNote"),
                tags: getItemTags(item),
                doi: safeGetField(item, "DOI"),
                year: yrStr,
                publication:
                  safeGetField(item, "publicationTitle") ||
                  safeGetField(item, "proceedingsTitle") ||
                  safeGetField(item, "bookTitle"),
              },
              query
            );
          }

          candidates.push({
            item,
            title,
            dateAdded: String(item.dateAdded || ""),
            yrNum,
            score,
          });
        }

        candidates.sort((a, b) => {
          if (sortBy === "relevance") {
            if (b.score !== a.score) return b.score - a.score;
            return b.dateAdded.localeCompare(a.dateAdded);
          }
          if (sortBy === "year") {
            return (b.yrNum || 0) - (a.yrNum || 0);
          }
          if (sortBy === "title") {
            return a.title.localeCompare(b.title);
          }
          return b.dateAdded.localeCompare(a.dateAdded);
        });

        const page = candidates.slice(offset, offset + limit).map((x) => ({
          ...serializeItemCompact(x.item),
          relevanceScore: query ? x.score : undefined,
        }));

        return {
          libraryID,
          query: query || null,
          total: candidates.length,
          offset,
          limit,
          hasMore: offset + page.length < candidates.length,
          items: page,
        };
      },
    },

    {
      name: "zotweave_search_fulltext",
      description:
        "Fast full-text search across indexed PDFs and notes using Zotero's native FTS5 full-text index. Returns matching parent papers with surrounding text snippets instead of dumping entire PDFs.",
      category: "search",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Phrase or keywords to search inside indexed PDF full text and notes." },
          libraryID: { type: "integer", description: "Optional libraryID (defaults to user My Library)." },
          collectionKey: { type: "string", description: "Optional collection key to scope full-text search." },
          limit: { type: "integer", description: "Max matching items to return (default 10, max 30)." },
          maxSnippetsPerItem: { type: "integer", description: "Snippets per match (default 2, max 5)." },
        },
        required: ["query"],
        additionalProperties: false,
      },
      async handler(args) {
        const libraryID = resolveLibraryID(args.libraryID);
        const query = String(args.query || "").trim();
        if (!query) throw new Error("query is required");

        const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30);
        const maxSnippets = Math.min(Math.max(Number(args.maxSnippetsPerItem) || 2, 1), 5);
        const collectionKey = typeof args.collectionKey === "string" ? args.collectionKey.trim() : "";

        // Optional collection scope set
        let allowedParentIds: Set<number> | null = null;
        if (collectionKey) {
          const col = Zotero.Collections.getByLibraryAndKey(libraryID, collectionKey);
          if (!col) throw new Error(`Collection not found: '${collectionKey}'`);
          allowedParentIds = new Set<number>(col.getChildItems?.(true) || []);
        }

        // 1. Primary path: Zotero native FTS5 fulltext search (millisecond speed in Zotero 10)
        let matchedIds: number[] = [];
        try {
          if (Zotero.Fulltext?.findItemsWithContent) {
            const rawIds = await Zotero.Fulltext.findItemsWithContent(query, libraryID);
            if (Array.isArray(rawIds)) {
              matchedIds = rawIds.map(Number);
            }
          }
        } catch {
          matchedIds = [];
        }

        // 2. Fallback: Zotero.Search fulltextContent (Zotero 8–10) or attachmentContent (Zotero 7)
        if (matchedIds.length === 0) {
          for (const cond of ["fulltextContent", "attachmentContent"]) {
            try {
              const s = new Zotero.Search({ libraryID });
              s.addCondition("deleted", "false");
              s.addCondition(cond, "contains", query);
              matchedIds = await s.search();
              if (matchedIds.length > 0) break;
            } catch {
              // Try next condition name
            }
          }
        }

        const matchedItems: any[] = await Zotero.Items.getAsync(matchedIds.slice(0, limit * 4));
        const seenParents = new Set<number>();
        const selectedPairs: Array<{ item: any; parent: any }> = [];

        // Batch-fetch missing parent regular items in one async call instead of sequential awaits
        const neededParentIds = new Set<number>();
        for (const item of matchedItems) {
          if (!item || item.deleted) continue;
          const parentId = item.parentItemID || item.id;
          if (allowedParentIds && !allowedParentIds.has(parentId)) continue;
          if (seenParents.has(parentId)) continue;
          seenParents.add(parentId);
          if (item.parentItemID) neededParentIds.add(item.parentItemID);
          selectedPairs.push({ item, parent: item.parentItemID ? null : item });
          if (selectedPairs.length >= limit) break;
        }

        const parentMap = new Map<number, any>();
        if (neededParentIds.size > 0) {
          const loadedParents: any[] = (await Zotero.Items.getAsync(Array.from(neededParentIds))) || [];
          for (const p of loadedParents) {
            if (p && !p.deleted) parentMap.set(p.id, p);
          }
        }

        const resolvedPairs = selectedPairs
          .map((pair) => ({
            item: pair.item,
            parent: pair.parent || parentMap.get(pair.item.parentItemID) || null,
          }))
          .filter((pair) => pair.parent && !pair.parent.deleted);

        // Read cached full-text files concurrently for all top-K matches
        const results = await Promise.all(
          resolvedPairs.map(async ({ item, parent }) => {
            let text = "";
            if (item.isAttachment?.()) {
              text = await readAttachmentCachedText(item);
            } else if (item.isNote?.()) {
              text = htmlToPlainText(item.getNote?.() || "");
            } else if (parent.isRegularItem?.()) {
              const attIds: number[] = parent.getAttachments?.() || [];
              const atts: any[] = attIds.length ? (await Zotero.Items.getAsync(attIds)) || [] : [];
              const pdfAtt = atts.find((a) => a && !a.deleted && a.attachmentContentType === "application/pdf");
              if (pdfAtt) text = await readAttachmentCachedText(pdfAtt);
            }

            const snippets = extractSnippets(text, query, maxSnippets, 160);
            return {
              ...serializeItemCompact(parent),
              matchedAttachmentKey: item.isAttachment?.() ? String(item.key) : null,
              snippets,
            };
          })
        );

        return {
          libraryID,
          query,
          totalCandidates: matchedIds.length,
          count: results.length,
          results,
        };
      },
    },

    {
      name: "zotweave_search_annotations",
      description:
        "Search personal PDF highlights, annotations, and comments across your Zotero library by keyword, color, or tag. Always preserve exact wording when quoting user highlights.",
      category: "search",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional keyword substring to match in highlighted text or comment." },
          color: { type: "string", description: "Optional highlight hex color filter (e.g. #ffd400, #ff6666)." },
          tag: { type: "string", description: "Optional tag on the annotation." },
          libraryID: { type: "integer", description: "Optional libraryID (defaults to user My Library)." },
          limit: { type: "integer", description: "Max annotations to return (default 25, max 100)." },
        },
        additionalProperties: false,
      },
      async handler(args, ctx) {
        const libraryID = resolveLibraryID(args.libraryID);
        const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
        const color = typeof args.color === "string" ? args.color.trim().toLowerCase() : "";
        const tag = typeof args.tag === "string" ? args.tag.trim().toLowerCase() : "";
        const defaultCap = ctx.limits?.maxAnnotations || 50;
        const limit = Math.min(Math.max(Number(args.limit) || Math.min(defaultCap, 50), 1), 200);

        const s = new Zotero.Search({ libraryID });
        s.addCondition("deleted", "false");
        s.addCondition("itemType", "is", "annotation");
        const ids: number[] = await s.search();
        const annotations: any[] = await Zotero.Items.getAsync(ids);

        const matches: Array<Record<string, unknown>> = [];
        for (const ann of annotations) {
          if (!ann || ann.deleted) continue;
          const text = String(ann.annotationText || "");
          const comment = String(ann.annotationComment || "");
          const annColor = String(ann.annotationColor || "").toLowerCase();
          const annTags = getItemTags(ann);

          if (color && annColor !== color) continue;
          if (tag && !annTags.some((t) => t.toLowerCase() === tag)) continue;
          if (query && !text.toLowerCase().includes(query) && !comment.toLowerCase().includes(query)) {
            continue;
          }

          let parentItemKey: string | null = null;
          let parentTitle = "";
          let parentYear: string | null = null;
          try {
            const att = ann.parentItemID ? Zotero.Items.get(ann.parentItemID) : null;
            const parent = att?.parentItemID ? Zotero.Items.get(att.parentItemID) : att;
            if (parent) {
              parentItemKey = String(parent.key);
              parentTitle = safeGetField(parent, "title");
              parentYear = extractYear(safeGetField(parent, "date"));
            }
          } catch {
            // Ignore
          }

          matches.push({
            annotationKey: String(ann.key),
            type: String(ann.annotationType || "highlight"),
            text,
            comment,
            color: String(ann.annotationColor || ""),
            pageLabel: String(ann.annotationPageLabel || ""),
            tags: annTags,
            parentItemKey,
            parentTitle,
            parentYear,
            dateModified: String(ann.dateModified || ""),
          });

          if (matches.length >= limit) break;
        }

        return {
          libraryID,
          count: matches.length,
          annotations: matches,
        };
      },
    },
  ];
}
