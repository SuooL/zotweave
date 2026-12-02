import type { ToolDefinition } from "../types";
import { serializeItemCompact } from "../utils/formatters";

declare const Zotero: any;

export function resolveLibraryID(raw?: unknown): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) return parseInt(raw.trim(), 10);
  return Zotero.Libraries.userLibraryID;
}

export async function getItemByKey(itemKey: string, libraryID?: number): Promise<any> {
  const key = String(itemKey || "").trim();
  if (!key) throw new Error("itemKey is required");

  const preferredLib = resolveLibraryID(libraryID);
  let item = await Zotero.Items.getByLibraryAndKeyAsync(preferredLib, key);
  if (item) return item;

  // If caller omitted libraryID and key lives in a group library, scan other libraries cleanly.
  if (libraryID === undefined || libraryID === null) {
    const libs = Zotero.Libraries.getAll?.() || [];
    for (const lib of libs) {
      if (lib.libraryID === preferredLib) continue;
      item = await Zotero.Items.getByLibraryAndKeyAsync(lib.libraryID, key);
      if (item) return item;
    }
  }
  throw new Error(`Item not found for itemKey='${key}'`);
}

function serializeCollection(col: any, includeSubcollections = false): Record<string, unknown> {
  const childIds: number[] = col.getChildItems?.(true) || [];
  const childCols: any[] = col.getChildCollections?.() || [];
  const base: Record<string, unknown> = {
    key: String(col.key),
    id: Number(col.id),
    libraryID: Number(col.libraryID),
    name: String(col.name),
    parentKey: col.parentKey ? String(col.parentKey) : null,
    itemCount: childIds.length,
    subcollectionCount: childCols.length,
  };
  if (includeSubcollections) {
    base.subcollections = childCols.map((child: any) => serializeCollection(child, true));
  }
  return base;
}

export function createLibraryTools(): ToolDefinition[] {
  return [
    {
      name: "zotweave_list_libraries",
      description:
        "List all available Zotero libraries (personal My Library and group libraries) with libraryID, name, type, and editable status.",
      category: "library",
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
        const libs = Zotero.Libraries.getAll?.() || [];
        const results = libs.map((lib: any) => ({
          libraryID: Number(lib.libraryID),
          name: String(lib.name || ""),
          libraryType: String(lib.libraryType || "user"),
          editable: Boolean(lib.editable),
          isUserLibrary: lib.libraryID === Zotero.Libraries.userLibraryID,
        }));
        return { count: results.length, libraries: results };
      },
    },

    {
      name: "zotweave_list_collections",
      description:
        "List collections in a Zotero library. Set recursive=true for the full nested hierarchy, parentKey to inspect one parent, or query to filter collections by name.",
      category: "library",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          libraryID: { type: "integer", description: "Optional Zotero libraryID (defaults to user My Library)." },
          parentKey: { type: "string", description: "Optional parent collection key to list direct children." },
          query: { type: "string", description: "Optional case-insensitive substring filter on collection name." },
          recursive: { type: "boolean", description: "Return nested subcollection trees recursively (default false)." },
        },
        additionalProperties: false,
      },
      async handler(args) {
        const libraryID = resolveLibraryID(args.libraryID);
        const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
        const recursive = Boolean(args.recursive);
        const parentKey = typeof args.parentKey === "string" ? args.parentKey.trim() : "";

        if (query) {
          const allCols: any[] = Zotero.Collections.getByLibrary(libraryID, true) || [];
          const matched = allCols
            .filter((c) => String(c.name || "").toLowerCase().includes(query))
            .map((c) => serializeCollection(c, recursive));
          return { libraryID, query, count: matched.length, collections: matched };
        }

        if (parentKey) {
          const parent = Zotero.Collections.getByLibraryAndKey(libraryID, parentKey);
          if (!parent) throw new Error(`Collection not found: '${parentKey}'`);
          const children: any[] = parent.getChildCollections?.() || [];
          return {
            libraryID,
            parentKey,
            parentName: String(parent.name),
            count: children.length,
            collections: children.map((c) => serializeCollection(c, recursive)),
          };
        }

        const topCols: any[] = Zotero.Collections.getByLibrary(libraryID, false) || [];
        return {
          libraryID,
          count: topCols.length,
          collections: topCols.map((c) => serializeCollection(c, recursive)),
        };
      },
    },

    {
      name: "zotweave_get_collection_items",
      description:
        "Get paginated compact summaries of items inside a specific Zotero collection. Optionally include items from nested subcollections.",
      category: "library",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          collectionKey: { type: "string", description: "The 8-character Zotero collection key." },
          libraryID: { type: "integer", description: "Optional libraryID (defaults to user My Library)." },
          includeSubcollections: { type: "boolean", description: "Include items from descendant collections (default false)." },
          limit: { type: "integer", description: "Max items to return (default 25, max 100)." },
          offset: { type: "integer", description: "Pagination offset (default 0)." },
        },
        required: ["collectionKey"],
        additionalProperties: false,
      },
      async handler(args) {
        const libraryID = resolveLibraryID(args.libraryID);
        const collectionKey = String(args.collectionKey || "").trim();
        const col = Zotero.Collections.getByLibraryAndKey(libraryID, collectionKey);
        if (!col) throw new Error(`Collection not found: '${collectionKey}'`);

        const includeSub = Boolean(args.includeSubcollections);
        const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 100);
        const offset = Math.max(Number(args.offset) || 0, 0);

        const idSet = new Set<number>();
        const collectIds = (c: any) => {
          const ids: number[] = c.getChildItems?.(true) || [];
          for (const id of ids) idSet.add(id);
          if (includeSub) {
            for (const sub of c.getChildCollections?.() || []) {
              collectIds(sub);
            }
          }
        };
        collectIds(col);

        const allIds = Array.from(idSet);
        const allItems: any[] = await Zotero.Items.getAsync(allIds);
        const regularItems = allItems
          .filter((it) => it && !it.deleted && it.isRegularItem?.())
          .sort((a, b) => String(b.dateAdded || "").localeCompare(String(a.dateAdded || "")));

        const slice = regularItems.slice(offset, offset + limit).map(serializeItemCompact);
        return {
          libraryID,
          collectionKey,
          collectionName: String(col.name),
          total: regularItems.length,
          offset,
          limit,
          hasMore: offset + slice.length < regularItems.length,
          items: slice,
        };
      },
    },

    {
      name: "zotweave_list_tags",
      description:
        "List tags in a Zotero library with usage counts, optionally filtered by substring. Useful before tagging items to keep taxonomy consistent.",
      category: "library",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          libraryID: { type: "integer", description: "Optional libraryID (defaults to user My Library)." },
          query: { type: "string", description: "Optional case-insensitive substring filter." },
          limit: { type: "integer", description: "Maximum tags to return (default 50, max 200)." },
        },
        additionalProperties: false,
      },
      async handler(args) {
        const libraryID = resolveLibraryID(args.libraryID);
        const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
        const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200);

        const rows = await Zotero.DB.queryAsync(
          `SELECT t.name AS tag, COUNT(it.itemID) AS count
           FROM tags t
           JOIN itemTags it ON t.tagID = it.tagID
           JOIN items i ON i.itemID = it.itemID
           LEFT JOIN deletedItems di ON di.itemID = i.itemID
           WHERE i.libraryID = ? AND di.itemID IS NULL
           GROUP BY t.tagID
           ORDER BY count DESC, t.name ASC`,
          [libraryID]
        );

        const filtered = (rows || [])
          .filter((r: any) => !query || String(r.tag || "").toLowerCase().includes(query))
          .slice(0, limit)
          .map((r: any) => ({ tag: String(r.tag), count: Number(r.count) }));

        return { libraryID, count: filtered.length, tags: filtered };
      },
    },
  ];
}
