import Schema from "@deepseek-ai/schemastery";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { DEFAULT_ZOTWEAVE_URL, ZotWeaveClient } from "./client.mjs";
import { createDshActivityTracker, extractMcpText, parseToolPayload } from "./activity.mjs";
import { registerRpcRoutes } from "./rpc.mjs";

export const name = "dsh-zotweave";

export const PLUGIN_VERSION = "0.0.3";

/** Only `tools` is strictly required so headless, tui, web, and desktop profiles all mount cleanly. */
export const inject = ["tools"];

const DEFAULT_CONFIG = {
  endpoint: DEFAULT_ZOTWEAVE_URL,
  mode: "readwrite",
  token: "",
  timeoutMs: 30000,
  enableLibrary: true,
  enableSearch: true,
  enableRead: true,
  enableCitation: true,
  enableSemantic: true,
  enableWrite: true,
  enableTrash: false,
};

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
})
  .default(DEFAULT_CONFIG)
  .volatile();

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

function normalizeConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    endpoint: String(src.endpoint || process.env.ZOTWEAVE_URL || DEFAULT_ZOTWEAVE_URL).trim() || DEFAULT_ZOTWEAVE_URL,
    mode: src.mode === "readonly" || (!src.mode && process.env.ZOTWEAVE_MODE === "readonly") ? "readonly" : "readwrite",
    token: String(src.token ?? process.env.ZOTWEAVE_TOKEN ?? ""),
    timeoutMs: Math.max(3000, Number(src.timeoutMs) || 30000),
    enableLibrary: src.enableLibrary ?? true,
    enableSearch: src.enableSearch ?? true,
    enableRead: src.enableRead ?? true,
    enableCitation: src.enableCitation ?? true,
    enableSemantic: src.enableSemantic ?? true,
    enableWrite: src.enableWrite ?? true,
    enableTrash: src.enableTrash ?? false,
  };
}

function ok(value) {
  return { ok: true, value };
}

function fail(code, message) {
  return {
    ok: false,
    error: {
      code,
      message: message instanceof Error ? message.message : String(message),
      details: {},
    },
  };
}

export function apply(ctx, rawConfig = {}) {
  const readRawConfig = () => (typeof rawConfig?.get === "function" ? rawConfig.get() : rawConfig);
  const activity = createDshActivityTracker(30);

  let config = normalizeConfig(readRawConfig());
  let client = null;
  let activeTools = [];
  let toolDisposers = [];

  function buildClient(cfg) {
    return new ZotWeaveClient({
      endpoint: cfg.endpoint,
      mode: cfg.mode,
      token: cfg.token,
      timeoutMs: cfg.timeoutMs,
      clientInfo: { name: "dsh-zotweave", version: PLUGIN_VERSION },
    });
  }

  async function callWithRetry(toolName, toolArgs, source = "agent") {
    const t0 = Date.now();
    let res;
    try {
      res = await client.callTool(toolName, toolArgs || {});
    } catch (firstErr) {
      if (client) {
        client.sessionId = null;
        client.initialized = false;
      }
      try {
        res = await client.callTool(toolName, toolArgs || {});
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        activity.record({
          toolName,
          toolArgs,
          result: null,
          durationMs: Date.now() - t0,
          isError: true,
          source,
          errorMessage: msg,
        });
        throw err;
      }
    }
    const text = extractMcpText(res);
    const isErr = Boolean(res?.isError);
    activity.record({
      toolName,
      toolArgs,
      result: res,
      durationMs: Date.now() - t0,
      isError: isErr,
      source,
      errorMessage: isErr ? text : "",
    });
    return { res, text, isErr };
  }

  function disposeTools() {
    for (const dispose of toolDisposers) {
      try {
        dispose();
      } catch {
        // Ignore
      }
    }
    toolDisposers = [];
  }

  function mountTools() {
    disposeTools();
    const prevClient = client;
    client = buildClient(config);
    if (prevClient) {
      prevClient.close().catch(() => {});
    }
    activeTools = ZOTWEAVE_DSH_TOOLS.filter((t) => isGroupEnabled(t.group, config));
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
          const { text, isErr } = await callWithRetry(spec.name, args || {}, "agent");
          if (isErr) {
            throw new Error(text || `ZotWeave tool '${spec.name}' returned an error`);
          }
          return text;
        },
      });
      toolDisposers.push(ctx.tools.register(def));
    }
  }

  async function buildStatusPayload() {
    let health = null;
    let offlineError = null;
    try {
      health = await client.health();
    } catch (err) {
      offlineError = err instanceof Error ? err.message : String(err);
    }

    let semanticStatus = null;
    if (health) {
      try {
        const res = await client.callTool("zotweave_semantic_status", {});
        semanticStatus = parseToolPayload(res);
      } catch {
        semanticStatus = null;
      }
    }

    return {
      pluginVersion: PLUGIN_VERSION,
      zoteroOnline: Boolean(health),
      offlineError,
      health,
      semanticStatus,
      activeToolCount: activeTools.length,
      activeTools: activeTools.map((t) => ({ name: t.name, group: t.group, readOnly: t.readOnly })),
      config: {
        endpoint: config.endpoint,
        mode: config.mode,
        hasToken: Boolean(config.token),
        timeoutMs: config.timeoutMs,
        enableLibrary: config.enableLibrary,
        enableSearch: config.enableSearch,
        enableRead: config.enableRead,
        enableCitation: config.enableCitation,
        enableSemantic: config.enableSemantic,
        enableWrite: config.enableWrite,
        enableTrash: config.enableTrash,
      },
      activity: activity.snapshot(),
    };
  }

  async function handleRpc(endpoint, payload = {}) {
    switch (endpoint) {
      case "status": {
        return ok(await buildStatusPayload());
      }
      case "search": {
        const query = String(payload?.query || "").trim();
        if (!query) return fail("invalid-argument", "Search query cannot be empty.");
        const searchMode = String(payload?.mode || "hybrid");
        const limit = Math.min(Math.max(Number(payload?.limit) || 12, 1), 30);
        let toolName = "zotweave_semantic_search";
        let toolArgs = { query, hybrid: true, limit };
        if (searchMode === "semantic") {
          toolName = "zotweave_semantic_search";
          toolArgs = { query, hybrid: false, limit };
        } else if (searchMode === "fulltext") {
          toolName = "zotweave_search_fulltext";
          toolArgs = { query, limit };
        } else if (searchMode === "metadata") {
          toolName = "zotweave_search";
          toolArgs = { query, limit };
        }
        const t0 = Date.now();
        try {
          const { res, text, isErr } = await callWithRetry(toolName, toolArgs, "ui");
          if (isErr) return fail("upstream-error", text || "Zotero search failed.");
          const parsed = parseToolPayload(res) || {};
          const items = Array.isArray(parsed.results)
            ? parsed.results
            : Array.isArray(parsed.items)
              ? parsed.items
              : [];
          return ok({
            mode: searchMode,
            query,
            durationMs: Date.now() - t0,
            count: items.length,
            results: items,
          });
        } catch (err) {
          return fail("zotero-offline", err);
        }
      }
      case "index": {
        const action = String(payload?.action || "").trim();
        const allowed = new Set(["build", "retry_failed", "pause", "resume", "abort"]);
        if (!allowed.has(action)) {
          return fail("invalid-argument", `Unsupported index action: ${action}`);
        }
        if (config.mode === "readonly") {
          return fail("readonly-mode", "Cannot manage semantic index while ZotWeave is in readonly mode.");
        }
        try {
          const { res, text, isErr } = await callWithRetry("zotweave_manage_index", { action }, "ui");
          if (isErr) return fail("upstream-error", text || "Index action failed.");
          return ok({
            action,
            result: parseToolPayload(res) || { message: text },
          });
        } catch (err) {
          return fail("zotero-offline", err);
        }
      }
      case "export": {
        const itemKey = String(payload?.itemKey || "").trim();
        if (!itemKey) return fail("invalid-argument", "itemKey is required.");
        const format = String(payload?.format || "bibtex");
        try {
          const { res, text, isErr } = await callWithRetry(
            "zotweave_export_citation",
            { itemKeys: [itemKey], format },
            "ui"
          );
          if (isErr) return fail("upstream-error", text || "Citation export failed.");
          const parsed = parseToolPayload(res);
          const citation = parsed?.citation || parsed?.bibtex || parsed?.text || text;
          return ok({ itemKey, format, citation: String(citation || "") });
        } catch (err) {
          return fail("zotero-offline", err);
        }
      }
      case "clear-activity": {
        activity.clear();
        return ok({ activity: activity.snapshot() });
      }
      default:
        return fail("internal", `dsh-zotweave: unknown endpoint ${JSON.stringify(endpoint)}`);
    }
  }

  ctx.effect(() => {
    mountTools();
    const unwatch =
      typeof ctx.on === "function"
        ? ctx.on("loader/volatile-update", () => {
            config = normalizeConfig(readRawConfig());
            mountTools();
          })
        : null;
    return () => {
      if (typeof unwatch === "function") unwatch();
      disposeTools();
      if (client) {
        client.close().catch(() => {});
        client = null;
      }
    };
  }, "dsh-zotweave: tools lifecycle");

  if (typeof ctx.inject === "function") {
    ctx.inject(["settings"], (settingsCtx) => {
      if (typeof settingsCtx.settings?.configure === "function") {
        settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber));
      }
    });

    ctx.inject(["systemPrompt"], (promptCtx) => {
      if (typeof promptCtx.systemPrompt?.section === "function") {
        promptCtx.effect(() =>
          promptCtx.systemPrompt.section({
            name: "plugin:dsh-zotweave",
            order: 650,
            text: () =>
              "ZotWeave tools (`zotweave_*`) connect directly to the user's local Zotero library. " +
              "Start with `zotweave_search`, `zotweave_semantic_search`, or `zotweave_search_fulltext` before reading PDFs via paged `zotweave_read_content`. " +
              "Prefer `zotweave_add_by_identifier` for DOI/arXiv/PMID/ISBN imports, preserve exact highlight wording from `zotweave_get_annotations`, " +
              "and confirm with the user before bulk metadata/tag edits or trashing items.",
          })
        );
      }
    });

    ctx.inject(["connection"], (connectionCtx) => {
      connectionCtx.effect(() => registerRpcRoutes(connectionCtx.connection, handleRpc));
    });
  } else if (ctx.systemPrompt?.section) {
    ctx.systemPrompt.section({
      name: "plugin:dsh-zotweave",
      order: 650,
      text: () =>
        "ZotWeave tools (`zotweave_*`) connect directly to the user's local Zotero library. " +
        "Start with `zotweave_search`, `zotweave_semantic_search`, or `zotweave_search_fulltext` before reading PDFs via paged `zotweave_read_content`. " +
        "Prefer `zotweave_add_by_identifier` for DOI/arXiv/PMID/ISBN imports, preserve exact highlight wording from `zotweave_get_annotations`, " +
        "and confirm with the user before bulk metadata/tag edits or trashing items.",
    });
  }
}
