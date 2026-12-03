import type { SemanticService } from "../semantic/indexer.ts";
import { rrfFuse } from "../semantic/math.ts";
import type { ToolDefinition } from "../types.ts";
import { extractYear, safeGetField, serializeItemCompact } from "../utils/formatters.ts";
import { getItemByKey, resolveLibraryID } from "./libraries.ts";

declare const Zotero: any;

export function createSemanticTools(getSemantic: () => SemanticService | null): ToolDefinition[] {
  return [
    {
      name: "zotweave_semantic_search",
      description:
        "Concept-based semantic search across your Zotero library using local Int8 quantized embeddings. Supports cross-lingual queries and optional hybrid RRF fusion with Zotero FTS5 full-text search.",
      category: "semantic",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Natural language query or research concept." },
          libraryID: { type: "integer", description: "Optional Zotero libraryID." },
          collectionKey: { type: "string", description: "Optional collection key scope." },
          yearFrom: { type: "integer", description: "Optional minimum publication year." },
          yearTo: { type: "integer", description: "Optional maximum publication year." },
          hybrid: {
            type: "boolean",
            description: "Fuse semantic vector ranking with Zotero native FTS5 fulltext via RRF (default from plugin settings).",
          },
          minScore: { type: "number", description: "Minimum cosine similarity threshold 0–1 (default 0.25)." },
          limit: { type: "integer", description: "Max papers to return (default from content preset, max 50)." },
        },
        required: ["query"],
        additionalProperties: false,
      },
      async handler(args, ctx) {
        const svc = getSemantic();
        if (!svc) throw new Error("Semantic service is not initialized.");

        const query = String(args.query || "").trim();
        if (!query) throw new Error("query is required");

        const libraryID = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const collectionKey = typeof args.collectionKey === "string" ? args.collectionKey.trim() : "";
        const yearFrom = typeof args.yearFrom === "number" ? args.yearFrom : null;
        const yearTo = typeof args.yearTo === "number" ? args.yearTo : null;
        const limit = Math.min(Math.max(Number(args.limit) || ctx.limits.defaultSearchLimit || 15, 1), 50);
        const minScore = typeof args.minScore === "number" ? args.minScore : 0.25;
        const useHybrid = args.hybrid !== undefined ? Boolean(args.hybrid) : ctx.config.semantic.hybridSearchDefault;

        const hasYearFilter = yearFrom !== null || yearTo !== null;
        const matchesYear = (item: any): boolean => {
          if (!hasYearFilter) return true;
          const yr = extractYear(safeGetField(item, "date"));
          const yrNum = yr ? parseInt(yr, 10) : null;
          if (yearFrom !== null && (yrNum === null || yrNum < yearFrom)) return false;
          if (yearTo !== null && (yrNum === null || yrNum > yearTo)) return false;
          return true;
        };

        const itemCache = new Map<string, any>();
        const resolveItemCached = async (itemKey: string): Promise<any | null> => {
          if (itemCache.has(itemKey)) return itemCache.get(itemKey);
          try {
            const it = await getItemByKey(itemKey, libraryID);
            itemCache.set(itemKey, it);
            return it;
          } catch {
            itemCache.set(itemKey, null);
            return null;
          }
        };

        let allowedItemKeys: Set<string> | null = null;
        if (collectionKey) {
          const libForCol = libraryID ?? Zotero.Libraries.userLibraryID;
          const col = Zotero.Collections.getByLibraryAndKey(libForCol, collectionKey);
          if (!col) throw new Error(`Collection not found: '${collectionKey}'`);
          const childIds: number[] = col.getChildItems?.(true) || [];
          const childItems: any[] = await Zotero.Items.getAsync(childIds);
          allowedItemKeys = new Set<string>();
          for (const it of childItems) {
            if (!it || it.deleted) continue;
            if (!matchesYear(it)) continue;
            const k = String(it.key);
            allowedItemKeys.add(k);
            itemCache.set(k, it);
          }
        }

        // Expand candidate pool when year filter is active outside a collection so Top-K never starves.
        const candidateLimit =
          hasYearFilter && !collectionKey
            ? Math.min(500, Math.max(limit * 10, 250))
            : useHybrid
            ? Math.min(500, limit * 2)
            : limit;

        const { hits, queryDimensions } = await svc.semanticSearch({
          query,
          libraryID,
          allowedItemKeys,
          minScore,
          limit: candidateLimit,
        });

        const hitMap = new Map(hits.map((h) => [h.itemKey, h]));
        let semanticKeys: string[] = [];
        for (const h of hits) {
          if (hasYearFilter && !collectionKey) {
            const it = await resolveItemCached(h.itemKey);
            if (!it || !matchesYear(it)) continue;
          }
          semanticKeys.push(h.itemKey);
        }

        let orderedKeys = semanticKeys;
        const rrfMap = new Map<string, { score: number; semanticRank: number | null; lexicalRank: number | null }>();

        if (useHybrid && Zotero.Fulltext?.findItemsWithContent) {
          try {
            const ftsLib = libraryID ?? Zotero.Libraries.userLibraryID;
            const rawIds: number[] = (await Zotero.Fulltext.findItemsWithContent(query, ftsLib)) || [];
            const ftsCap = hasYearFilter && !collectionKey ? Math.min(500, Math.max(limit * 10, 250)) : limit * 3;
            const ftsItems: any[] = await Zotero.Items.getAsync(rawIds.slice(0, ftsCap));
            const lexicalKeys: string[] = [];
            const seen = new Set<string>();
            for (const it of ftsItems) {
              if (!it || it.deleted) continue;
              const parent = it.parentItemID ? await Zotero.Items.getAsync(it.parentItemID) : it;
              if (!parent || parent.deleted) continue;
              const k = String(parent.key);
              if (allowedItemKeys && !allowedItemKeys.has(k)) continue;
              if (hasYearFilter && !collectionKey && !matchesYear(parent)) continue;
              if (!seen.has(k)) {
                seen.add(k);
                itemCache.set(k, parent);
                lexicalKeys.push(k);
              }
            }
            const fused = rrfFuse(semanticKeys, lexicalKeys);
            orderedKeys = fused.map((f) => f.itemKey);
            for (const f of fused) {
              rrfMap.set(f.itemKey, {
                score: Number(f.score.toFixed(5)),
                semanticRank: f.semanticRank,
                lexicalRank: f.lexicalRank,
              });
            }
          } catch {
            // Fall back to pure semantic ordering
          }
        }

        const results: Array<Record<string, unknown>> = [];
        for (const itemKey of orderedKeys) {
          if (results.length >= limit) break;
          const item = await resolveItemCached(itemKey);
          if (!item || !matchesYear(item)) continue;

          const vecHit = hitMap.get(itemKey);
          const fusedInfo = rrfMap.get(itemKey);
          results.push({
            ...serializeItemCompact(item),
            semanticScore: vecHit ? Number(vecHit.score.toFixed(4)) : null,
            matchedPassage: vecHit ? vecHit.bestChunkText.slice(0, 360) : null,
            matchedChunks: vecHit ? vecHit.matchedChunks : 0,
            ...(fusedInfo ? { hybridRrf: fusedInfo } : {}),
          });
        }

        return {
          query,
          hybrid: useHybrid,
          queryDimensions,
          count: results.length,
          results,
        };
      },
    },

    {
      name: "zotweave_find_similar",
      description:
        "Find papers in your Zotero library that are semantically most similar to a given itemKey based on Int8 vector embeddings.",
      category: "semantic",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKey: { type: "string", description: "Seed Zotero itemKey." },
          libraryID: { type: "integer", description: "Optional libraryID." },
          minScore: { type: "number", description: "Minimum cosine similarity (default 0.3)." },
          limit: { type: "integer", description: "Max similar papers (default 10, max 30)." },
        },
        required: ["itemKey"],
        additionalProperties: false,
      },
      async handler(args) {
        const svc = getSemantic();
        if (!svc) throw new Error("Semantic service is not initialized.");

        const itemKey = String(args.itemKey || "").trim();
        if (!itemKey) throw new Error("itemKey is required");
        const libraryID = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30);
        const minScore = typeof args.minScore === "number" ? args.minScore : 0.3;

        const seed = await getItemByKey(itemKey, libraryID);
        const hits = await svc.findSimilar({
          itemKey: String(seed.key),
          libraryID,
          minScore,
          limit,
        });

        const similar: Array<Record<string, unknown>> = [];
        for (const h of hits) {
          try {
            const item = await getItemByKey(h.itemKey, h.libraryID);
            similar.push({
              ...serializeItemCompact(item),
              similarity: Number(h.score.toFixed(4)),
              matchedPassage: h.bestChunkText.slice(0, 300),
            });
          } catch {
            // Skip deleted items
          }
        }

        return {
          seedItemKey: String(seed.key),
          seedTitle: safeGetField(seed, "title"),
          count: similar.length,
          similar,
        };
      },
    },

    {
      name: "zotweave_semantic_status",
      description:
        "Inspect ZotWeave semantic search & vector index status: enabled state, model, dimensions, indexed/failed item counts, DB size, live indexing progress/ETA, and Embedding API token/cost usage.",
      category: "semantic",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      async handler() {
        const svc = getSemantic();
        if (!svc) throw new Error("Semantic service is not initialized.");
        return svc.getFullStatus();
      },
    },

    {
      name: "zotweave_manage_index",
      description:
        "Control the local ZotWeave semantic vector index: trigger incremental build, full rebuild, retry failed items, pause, resume, abort, clear, or immediately index one itemKey.",
      category: "semantic",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["build", "rebuild", "retry_failed", "pause", "resume", "abort", "clear", "index_item"],
            description: "Index lifecycle action.",
          },
          itemKey: { type: "string", description: "Required when action='index_item'." },
          libraryID: { type: "integer", description: "Optional libraryID scope." },
        },
        required: ["action"],
        additionalProperties: false,
      },
      async handler(args) {
        const svc = getSemantic();
        if (!svc) throw new Error("Semantic service is not initialized.");
        const action = String(args.action || "");
        const libraryID = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;

        if (action === "build" || action === "rebuild" || action === "retry_failed") {
          return { action, progress: svc.startIndexJob(action, libraryID) };
        }
        if (action === "pause") return { action, progress: svc.pause() };
        if (action === "resume") return { action, progress: svc.resume() };
        if (action === "abort") return { action, progress: svc.abort() };
        if (action === "clear") {
          await svc.clearIndex();
          return { action, status: "cleared" };
        }
        if (action === "index_item") {
          const itemKey = String(args.itemKey || "").trim();
          if (!itemKey) throw new Error("itemKey is required for action='index_item'");
          const res = await svc.indexSingleItem(itemKey, libraryID);
          return { action, itemKey, ...res };
        }
        throw new Error(`Unsupported index action: '${action}'`);
      },
    },
  ];
}
