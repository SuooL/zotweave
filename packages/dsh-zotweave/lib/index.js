import Schema from "@deepseek-ai/schemastery";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { DEFAULT_ZOTWEAVE_URL, ZotWeaveClient } from "./client.mjs";

export const name = "dsh-zotweave";

export const inject = ["tools", "systemPrompt"];

export const Config = Schema.object({
  endpoint: Schema.string()
    .default(DEFAULT_ZOTWEAVE_URL)
    .description("ZotWeave Streamable HTTP MCP endpoint inside local Zotero."),
  mode: Schema.union(["readwrite", "readonly"])
    .default("readwrite")
    .description("Allow read+write or restrict to read-only."),
  token: Schema.string()
    .default("")
    .description("Optional Bearer token configured in Zotero Preferences -> ZotWeave."),
  timeoutMs: Schema.number()
    .default(30000)
    .description("Request timeout in milliseconds."),
  enableLibrary: Schema.boolean().default(true).description("Register library/collection/tag browsing tools."),
  enableSearch: Schema.boolean().default(true).description("Register metadata, FTS5 fulltext, and annotation search tools."),
  enableRead: Schema.boolean().default(true).description("Register item detail, paged PDF reader, and annotation reader tools."),
  enableCitation: Schema.boolean().default(true).description("Register BibTeX/CSL citation export tools."),
  enableSemantic: Schema.boolean().default(true).description("Register Int8 semantic search, similarity, status, and index management tools."),
  enableWrite: Schema.boolean().default(true).description("Register DOI import, item/tag/note/collection write tools."),
  enableTrash: Schema.boolean().default(false).description("Register recoverable trash tool (disabled by default)."),
});

/**
 * Canonical ZotWeave tool catalog mapped to DeepSeek Harness defineTool() schema.
 */
export const ZOTWEAVE_DSH_TOOLS = [
  {
    group: "library",
    readOnly: true,
    name: "zotweave_list_libraries",
    description: "List all available Zotero libraries (personal My Library and group libraries).",
    parameters: {},
  },
  {
    group: "library",
    readOnly: true,
    name: "zotweave_list_collections",
    description: "List collections in a Zotero library. Use recursive=true for nested hierarchy or query to filter by name.",
    parameters: {
      libraryID: { type: "number", description: "Optional Zotero libraryID." },
      parentKey: { type: "string", description: "Optional parent collection key." },
      query: { type: "string", description: "Optional substring filter on collection name." },
      recursive: { type: "boolean", description: "Return nested subcollections recursively." },
    },
  },
  {
    group: "library",
    readOnly: true,
    name: "zotweave_get_collection_items",
    description: "Get paginated compact item summaries inside a Zotero collection.",
    parameters: {
      collectionKey: { type: "string", required: true, description: "Zotero collection key." },
      libraryID: { type: "number", description: "Optional Zotero libraryID." },
      includeSubcollections: { type: "boolean", description: "Include items in descendant collections." },
      limit: { type: "number", description: "Max items (default 25, max 100)." },
      offset: { type: "number", description: "Pagination offset." },
    },
  },
  {
    group: "library",
    readOnly: true,
    name: "zotweave_list_tags",
    description: "List tags in a Zotero library with usage counts, optionally filtered by substring.",
    parameters: {
      libraryID: { type: "number", description: "Optional Zotero libraryID." },
      query: { type: "string", description: "Optional tag substring filter." },
      limit: { type: "number", description: "Max tags to return (default 50)." },
    },
  },
  {
    group: "search",
    readOnly: true,
    name: "zotweave_search",
    description: "Fast metadata search across Zotero with relevance ranking and structured filters (query, author, tag, collectionKey, itemType, yearFrom, yearTo).",
    parameters: {
      query: { type: "string", description: "Keywords, title phrase, or DOI." },
      author: { type: "string", description: "Author/creator substring." },
      tag: { type: "string", description: "Exact tag filter." },
      collectionKey: { type: "string", description: "Scope search to collection key." },
      itemType: { type: "string", description: "Zotero itemType filter." },
      yearFrom: { type: "number", description: "Minimum publication year." },
      yearTo: { type: "number", description: "Maximum publication year." },
      libraryID: { type: "number", description: "Optional libraryID." },
      sortBy: { type: "string", enum: ["relevance", "dateAdded", "year", "title"], description: "Sort order." },
      limit: { type: "number", description: "Max results (default 15, max 50)." },
      offset: { type: "number", description: "Pagination offset." },
    },
  },
  {
    group: "search",
    readOnly: true,
    name: "zotweave_search_fulltext",
    description: "Fast full-text search across indexed PDFs and notes using Zotero's native FTS5 index. Returns matching papers with text snippets.",
    parameters: {
      query: { type: "string", required: true, description: "Phrase or keywords to search inside full text." },
      libraryID: { type: "number", description: "Optional libraryID." },
      collectionKey: { type: "string", description: "Optional collection scope." },
      limit: { type: "number", description: "Max matching items (default 10)." },
      maxSnippetsPerItem: { type: "number", description: "Max snippets per match (default 2)." },
    },
  },
  {
    group: "search",
    readOnly: true,
    name: "zotweave_search_annotations",
    description: "Search PDF highlights and personal annotations across Zotero by keyword, color, or tag.",
    parameters: {
      query: { type: "string", description: "Keyword substring in highlight or comment." },
      color: { type: "string", description: "Highlight hex color filter." },
      tag: { type: "string", description: "Annotation tag filter." },
      libraryID: { type: "number", description: "Optional libraryID." },
      limit: { type: "number", description: "Max annotations (default 25)." },
    },
  },
  {
    group: "read",
    readOnly: true,
    name: "zotweave_get_item",
    description: "Get complete bibliographic metadata, abstract, tags, collections, attachments, and note previews for a Zotero item.",
    parameters: {
      itemKey: { type: "string", required: true, description: "Zotero itemKey." },
      libraryID: { type: "number", description: "Optional libraryID." },
    },
  },
  {
    group: "read",
    readOnly: true,
    name: "zotweave_read_content",
    description: "Read full-text content from a paper PDF, attachment, note, or abstract with page-range (pageStart/pageEnd) and character paging (offset/maxChars).",
    parameters: {
      itemKey: { type: "string", required: true, description: "Regular item, attachment, or note key." },
      attachmentKey: { type: "string", description: "Optional specific attachment key." },
      libraryID: { type: "number", description: "Optional libraryID." },
      pageStart: { type: "number", description: "Optional 1-based start page." },
      pageEnd: { type: "number", description: "Optional 1-based end page (inclusive)." },
      offset: { type: "number", description: "Character offset (default 0)." },
      maxChars: { type: "number", description: "Max chars to return (default 24000, max 80000)." },
    },
  },
  {
    group: "read",
    readOnly: true,
    name: "zotweave_get_annotations",
    description: "Retrieve PDF highlights, comments, colors, and page labels for a specific Zotero item or attachment.",
    parameters: {
      itemKey: { type: "string", required: true, description: "Regular item or PDF attachment key." },
      libraryID: { type: "number", description: "Optional libraryID." },
      color: { type: "string", description: "Optional highlight hex color filter." },
      tag: { type: "string", description: "Optional tag filter." },
    },
  },
  {
    group: "citation",
    readOnly: true,
    name: "zotweave_export_citation",
    description: "Export Zotero items as BibTeX, BibLaTeX, CSL-JSON (using Better BibTeX when installed), or formatted CSL bibliography/in-text citations.",
    parameters: {
      itemKeys: { type: "array", items: { type: "string" }, required: true, description: "List of itemKeys." },
      format: {
        type: "string",
        enum: ["bibtex", "biblatex", "csljson", "bibliography", "in-text"],
        description: "Citation format (default: bibtex).",
      },
      styleID: { type: "string", description: "CSL style ID (e.g. apa, ieee, nature)." },
      locale: { type: "string", description: "Optional CSL locale (e.g. en-US, zh-CN)." },
      libraryID: { type: "number", description: "Optional libraryID." },
    },
  },
  {
    group: "citation",
    readOnly: true,
    name: "zotweave_list_citation_styles",
    description: "List available CSL citation styles installed in Zotero.",
    parameters: {
      query: { type: "string", description: "Optional filter by style title or ID." },
      limit: { type: "number", description: "Max styles (default 30)." },
    },
  },
  {
    group: "semantic",
    readOnly: true,
    name: "zotweave_semantic_search",
    description: "Concept-based semantic search across Zotero using local Int8 quantized embeddings with optional hybrid RRF fusion over FTS5.",
    parameters: {
      query: { type: "string", required: true, description: "Natural language research query or concept." },
      libraryID: { type: "number", description: "Optional libraryID." },
      collectionKey: { type: "string", description: "Optional collection key scope." },
      yearFrom: { type: "number", description: "Optional minimum publication year." },
      yearTo: { type: "number", description: "Optional maximum publication year." },
      hybrid: { type: "boolean", description: "Fuse semantic vectors with Zotero FTS5 fulltext via RRF." },
      minScore: { type: "number", description: "Minimum cosine similarity threshold 0-1 (default 0.25)." },
      limit: { type: "number", description: "Max results (default from content preset, max 50)." },
    },
  },
  {
    group: "semantic",
    readOnly: true,
    name: "zotweave_find_similar",
    description: "Find papers in Zotero semantically closest to a given itemKey based on Int8 embeddings.",
    parameters: {
      itemKey: { type: "string", required: true, description: "Seed Zotero itemKey." },
      libraryID: { type: "number", description: "Optional libraryID." },
      minScore: { type: "number", description: "Minimum cosine similarity (default 0.3)." },
      limit: { type: "number", description: "Max similar papers (default 10)." },
    },
  },
  {
    group: "semantic",
    readOnly: true,
    name: "zotweave_semantic_status",
    description: "Inspect ZotWeave semantic search & local Int8 vector index status, progress, ETA, DB size, and Embedding API usage.",
    parameters: {},
  },
  {
    group: "semantic",
    readOnly: false,
    name: "zotweave_manage_index",
    description: "Control the local ZotWeave semantic vector index (build, rebuild, retry_failed, pause, resume, abort, clear, index_item).",
    parameters: {
      action: {
        type: "string",
        enum: ["build", "rebuild", "retry_failed", "pause", "resume", "abort", "clear", "index_item"],
        required: true,
        description: "Index lifecycle action.",
      },
      itemKey: { type: "string", description: "Required when action='index_item'." },
      libraryID: { type: "number", description: "Optional libraryID scope." },
    },
  },
  {
    group: "write",
    readOnly: false,
    name: "zotweave_add_by_identifier",
    description: "Add papers to Zotero by DOI, arXiv ID, PMID, ISBN, or ADS bibcode via official Zotero translators (with duplicate checking).",
    parameters: {
      identifiers: { type: "array", items: { type: "string" }, required: true, description: "1-10 DOIs/arXiv IDs/PMIDs/ISBNs." },
      libraryID: { type: "number", description: "Target libraryID." },
      collectionKeys: { type: "array", items: { type: "string" }, description: "Collections to place imported items in." },
      tags: { type: "array", items: { type: "string" }, description: "Tags to attach." },
      skipDuplicates: { type: "boolean", description: "Skip existing DOI duplicates (default true)." },
    },
  },
  {
    group: "write",
    readOnly: false,
    name: "zotweave_create_item",
    description: "Create a new Zotero item manually or import a local file (PDF/Markdown) as an attachment.",
    parameters: {
      itemType: { type: "string", description: "Zotero itemType (default journalArticle)." },
      fields: {
        type: "object",
        additionalProperties: true,
        description: "Metadata fields map (title, date, DOI, url, abstractNote, etc.).",
      },
      creators: { type: "array", items: { type: "string" }, description: "Author names ('First Last')." },
      collectionKeys: { type: "array", items: { type: "string" }, description: "Target collection keys." },
      tags: { type: "array", items: { type: "string" }, description: "Tags to attach." },
      filePath: { type: "string", description: "Optional absolute local file path to import." },
      parentItemKey: { type: "string", description: "Optional parent itemKey when attaching filePath." },
      libraryID: { type: "number", description: "Optional libraryID." },
    },
  },
  {
    group: "write",
    readOnly: false,
    name: "zotweave_update_item",
    description: "Update metadata fields or creators on an existing regular Zotero item and return a diff.",
    parameters: {
      itemKey: { type: "string", required: true, description: "Target itemKey." },
      libraryID: { type: "number", description: "Optional libraryID." },
      fields: {
        type: "object",
        additionalProperties: true,
        description: "Metadata fields to update.",
      },
      creators: { type: "array", items: { type: "string" }, description: "Optional replacement creators." },
    },
  },
  {
    group: "write",
    readOnly: false,
    name: "zotweave_manage_tags",
    description: "Add, remove, or replace tags on one or more Zotero items.",
    parameters: {
      itemKeys: { type: "array", items: { type: "string" }, required: true, description: "Target item keys." },
      action: { type: "string", enum: ["add", "remove", "replace"], required: true, description: "Tag operation." },
      tags: { type: "array", items: { type: "string" }, required: true, description: "Tags list." },
      libraryID: { type: "number", description: "Optional libraryID." },
    },
  },
  {
    group: "write",
    readOnly: false,
    name: "zotweave_upsert_note",
    description: "Create a child or standalone Zotero note, or update/append an existing note using Markdown.",
    parameters: {
      content: { type: "string", required: true, description: "Note body in Markdown." },
      parentItemKey: { type: "string", description: "Parent itemKey for a new child note." },
      noteKey: { type: "string", description: "Existing note key to update or append." },
      mode: { type: "string", enum: ["create", "replace", "append"], description: "Write mode." },
      tags: { type: "array", items: { type: "string" }, description: "Optional tags." },
      libraryID: { type: "number", description: "Optional libraryID." },
    },
  },
  {
    group: "write",
    readOnly: false,
    name: "zotweave_manage_collection",
    description: "Create, rename, or move a Zotero collection, or add/remove items from a collection.",
    parameters: {
      action: {
        type: "string",
        enum: ["create", "rename", "move", "add_items", "remove_items"],
        required: true,
        description: "Collection operation.",
      },
      name: { type: "string", description: "Collection name (for create/rename)." },
      collectionKey: { type: "string", description: "Target collection key." },
      parentKey: { type: "string", description: "Parent collection key (empty string moves to root)." },
      itemKeys: { type: "array", items: { type: "string" }, description: "Item keys for add_items/remove_items." },
      libraryID: { type: "number", description: "Optional libraryID." },
    },
  },
  {
    group: "trash",
    readOnly: false,
    name: "zotweave_trash_items",
    description: "Move Zotero items to Trash (recoverable; requires allowTrash enabled in Zotero Preferences -> ZotWeave).",
    parameters: {
      itemKeys: { type: "array", items: { type: "string" }, required: true, description: "Item keys to trash." },
      libraryID: { type: "number", description: "Optional libraryID." },
    },
  },
];

function isGroupEnabled(group, config) {
  if (group === "library") return config.enableLibrary !== false;
  if (group === "search") return config.enableSearch !== false;
  if (group === "read") return config.enableRead !== false;
  if (group === "citation") return config.enableCitation !== false;
  if (group === "semantic") return config.enableSemantic !== false;
  if (group === "write") return config.mode !== "readonly" && config.enableWrite !== false;
  if (group === "trash") return config.mode !== "readonly" && config.enableTrash === true;
  return false;
}

function extractMcpText(result) {
  if (!result) return "";
  if (Array.isArray(result.content)) {
    return result.content
      .map((c) => (c && typeof c.text === "string" ? c.text : JSON.stringify(c)))
      .join("\n");
  }
  return typeof result === "string" ? result : JSON.stringify(result, null, 2);
}

export function apply(ctx, rawConfig = {}) {
  const config = {
    endpoint: rawConfig.endpoint || process.env.ZOTWEAVE_URL || DEFAULT_ZOTWEAVE_URL,
    mode: rawConfig.mode || process.env.ZOTWEAVE_MODE || "readwrite",
    token: rawConfig.token ?? process.env.ZOTWEAVE_TOKEN ?? "",
    timeoutMs: rawConfig.timeoutMs || 30000,
    enableLibrary: rawConfig.enableLibrary ?? true,
    enableSearch: rawConfig.enableSearch ?? true,
    enableRead: rawConfig.enableRead ?? true,
    enableCitation: rawConfig.enableCitation ?? true,
    enableSemantic: rawConfig.enableSemantic ?? true,
    enableWrite: rawConfig.enableWrite ?? true,
    enableTrash: rawConfig.enableTrash ?? false,
  };

  const client = new ZotWeaveClient({
    endpoint: config.endpoint,
    mode: config.mode,
    token: config.token,
    timeoutMs: config.timeoutMs,
    clientInfo: { name: "dsh-zotweave", version: "0.0.2" },
  });

  const activeTools = ZOTWEAVE_DSH_TOOLS.filter((t) => isGroupEnabled(t.group, config));

  ctx.effect(() => {
    const unregisters = [];
    for (const spec of activeTools) {
      const def = defineTool({
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters,
        output: {
          schema: { type: "string" },
          render: (_args, result) => [{ type: "text", text: String(result ?? "") }],
        },
        isConcurrencySafe: () => spec.readOnly,
        async execute(args) {
          const res = await client.callTool(spec.name, args || {});
          const text = extractMcpText(res);
          if (res?.isError) {
            throw new Error(text || `ZotWeave tool '${spec.name}' returned an error`);
          }
          return text;
        },
      });
      unregisters.push(ctx.tools.register(def));
    }

    return () => {
      for (const unregister of unregisters) {
        try {
          unregister();
        } catch {
          // Ignore
        }
      }
      client.close().catch(() => {});
    };
  });

  if (ctx.systemPrompt?.section) {
    ctx.systemPrompt.section({
      name: "plugin:dsh-zotweave",
      order: 650,
      text: () =>
        "ZotWeave tools (`zotweave_*`) connect directly to the user's local Zotero library. " +
        "Start with `zotweave_search` or `zotweave_search_fulltext` before reading PDFs via paged `zotweave_read_content`. " +
        "Prefer `zotweave_add_by_identifier` for DOI/arXiv/PMID/ISBN imports, preserve exact highlight wording from `zotweave_get_annotations`, " +
        "and confirm with the user before bulk metadata/tag edits or trashing items.",
    });
  }
}
