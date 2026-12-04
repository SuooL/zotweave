#!/usr/bin/env node
/**
 * ZotWeave Stdio <-> Streamable HTTP MCP Bridge (Zero third-party dependencies).
 *
 * Bridges any Stdio MCP client (Antigravity, Claude Desktop, Claude Code, OpenAI Codex,
 * Cursor, Cherry Studio, etc.) to the local ZotWeave Zotero plugin at http://127.0.0.1:23121/mcp.
 *
 * Key advantages over raw HTTP configs:
 *  - Explicitly bypasses HTTP_PROXY / HTTPS_PROXY for 127.0.0.1
 *  - Survives Zotero restarts and lazy-connects when Zotero starts after the AI client
 *  - Optional client-side ZOTWEAVE_MODE=readonly guard
 *  - Optional --enable-ui flag serving the ZotWeave Live Antigravity MCP App (ui://zotweave-live/app.html)
 *    with persistent per-project/session literature activity telemetry and interactive Zotero controls.
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = "ui://zotweave-live/app.html";
const APP_MIME = "text/html;profile=mcp-app";

async function loadModuleFrom(candidates, label) {
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return import(pathToFileURL(p).href);
    }
  }
  throw new Error(`Could not locate ${label}`);
}

const { ZotWeaveClient, CLIENT_PROTOCOL_VERSION } = await loadModuleFrom(
  [path.resolve(__dirname, "./client.mjs"), path.resolve(__dirname, "../../core/src/client.mjs")],
  "ZotWeave core client.mjs"
);

const { ActivityStore, parseToolPayload } = await loadModuleFrom(
  [path.resolve(__dirname, "./activity-store.mjs"), path.resolve(__dirname, "../src/activity-store.mjs")],
  "ZotWeave activity-store.mjs"
);

function parseCliArgs(argv) {
  const opts = {
    enableUi: process.env.ZOTWEAVE_ENABLE_UI === "1",
    dataDir: process.env.ZOTWEAVE_DATA_DIR || "",
    uiHtml: process.env.ZOTWEAVE_UI_HTML || "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--url" && argv[i + 1]) opts.endpoint = argv[++i];
    else if (a.startsWith("--url=")) opts.endpoint = a.slice("--url=".length);
    else if (a === "--token" && argv[i + 1]) opts.token = argv[++i];
    else if (a.startsWith("--token=")) opts.token = a.slice("--token=".length);
    else if (a === "--mode" && argv[i + 1]) opts.mode = argv[++i];
    else if (a.startsWith("--mode=")) opts.mode = a.slice("--mode=".length);
    else if (a === "--enable-ui") opts.enableUi = true;
    else if (a === "--data-dir" && argv[i + 1]) opts.dataDir = argv[++i];
    else if (a.startsWith("--data-dir=")) opts.dataDir = a.slice("--data-dir=".length);
    else if (a === "--ui-html" && argv[i + 1]) opts.uiHtml = argv[++i];
    else if (a.startsWith("--ui-html=")) opts.uiHtml = a.slice("--ui-html=".length);
  }
  return opts;
}

const cliOpts = parseCliArgs(process.argv.slice(2));
const client = new ZotWeaveClient({
  endpoint: cliOpts.endpoint,
  token: cliOpts.token,
  mode: cliOpts.mode,
  clientInfo: { name: "zotweave-mcp-bridge", version: "0.0.1" },
});
const activityStore = cliOpts.enableUi || cliOpts.dataDir ? new ActivityStore(cliOpts.dataDir || undefined) : null;

function resolveUiHtmlPath() {
  const candidates = [
    cliOpts.uiHtml,
    path.resolve(__dirname, "../ui/app.html"),
    path.resolve(__dirname, "../../live-ui/dist/app.html"),
    path.resolve(__dirname, "../../../packages/live-ui/dist/app.html"),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function readUiHtml() {
  const htmlPath = resolveUiHtmlPath();
  if (!htmlPath) {
    throw new Error("ZotWeave Live UI bundle (app.html) not found. Run `npm run build` to generate it.");
  }
  return fs.readFileSync(htmlPath, "utf8");
}

function getUiToolDefinitions() {
  return [
    {
      name: "zotweave_live",
      title: "ZotWeave Live",
      description:
        "Open or refresh the interactive ZotWeave Live dashboard showing papers retrieved/read in this project, live Zotero search workbench, highlights inspector, and Int8 semantic index health.",
      inputSchema: {
        type: "object",
        properties: {
          project: {
            type: "string",
            description: "Optional project name to bind or filter the dashboard view.",
          },
          collectionKey: {
            type: "string",
            description: "Optional Zotero collectionKey to associate with the active project.",
          },
          focusItemKey: {
            type: "string",
            description: "Optional Zotero itemKey to focus in the paper inspector.",
          },
          tab: {
            type: "string",
            enum: ["papers", "activity", "search", "index"],
            description: "Optional initial tab to open.",
          },
        },
        additionalProperties: false,
      },
      _meta: {
        ui: { resourceUri: APP_URI },
        "com.google.antigravity/ui": {
          entrypoints: [
            { type: "aux_pane", title: "ZotWeave Live" },
            { type: "global", title: "ZotWeave Live" },
          ],
        },
      },
    },
    {
      name: "zotweave_ui_snapshot",
      description: "Internal app-only snapshot for ZotWeave Live UI.",
      inputSchema: {
        type: "object",
        properties: {
          scope: { type: "string", enum: ["session", "today", "all"] },
          project: { type: "string" },
          includeCollections: { type: "boolean" },
        },
        additionalProperties: false,
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "zotweave_ui_search",
      description: "Internal app-only interactive Zotero search for ZotWeave Live UI.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          mode: { type: "string", enum: ["hybrid", "semantic", "fulltext", "metadata"] },
          collectionKey: { type: "string" },
          yearFrom: { type: "integer" },
          yearTo: { type: "integer" },
          limit: { type: "integer" },
        },
        required: ["query"],
        additionalProperties: false,
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "zotweave_ui_item_detail",
      description: "Internal app-only item metadata, highlights, and BibTeX loader.",
      inputSchema: {
        type: "object",
        properties: {
          itemKey: { type: "string" },
        },
        required: ["itemKey"],
        additionalProperties: false,
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "zotweave_ui_open_zotero",
      description: "Internal app-only launcher to select an item in Zotero Desktop.",
      inputSchema: {
        type: "object",
        properties: {
          itemKey: { type: "string" },
        },
        required: ["itemKey"],
        additionalProperties: false,
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "zotweave_ui_index_action",
      description: "Internal app-only semantic index controller.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["build", "rebuild", "retry_failed", "pause", "resume", "abort"] },
        },
        required: ["action"],
        additionalProperties: false,
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "zotweave_ui_set_project",
      description: "Internal app-only project/collection scope switcher.",
      inputSchema: {
        type: "object",
        properties: {
          project: { type: "string" },
          collectionKey: { type: "string" },
        },
        required: ["project"],
        additionalProperties: false,
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "zotweave_ui_clear_activity",
      description: "Internal app-only telemetry reset.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      _meta: { ui: { visibility: ["app"] } },
    },
  ];
}

function writeStdout(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function logErr(msg) {
  if (process.env.ZOTWEAVE_DEBUG === "1") {
    process.stderr.write(`[zotweave-bridge] ${msg}\n`);
  }
}

async function callUpstreamWithRetry(toolName, toolArgs) {
  try {
    return await client.callTool(toolName, toolArgs);
  } catch {
    client.sessionId = null;
    client.initialized = false;
    return await client.callTool(toolName, toolArgs);
  }
}

function structuredResult(data, textSummary) {
  return {
    isError: false,
    content: [{ type: "text", text: textSummary || JSON.stringify(data) }],
    structuredContent: data,
  };
}

function errorResult(message) {
  return {
    isError: true,
    content: [{ type: "text", text: String(message || "Unknown error") }],
    structuredContent: { ok: false, error: String(message || "Unknown error") },
  };
}

let cachedCollections = { ts: 0, items: [] };

async function buildLiveSnapshot({ scope = "all", project = "", includeCollections = false } = {}) {
  const base = activityStore ? activityStore.getSnapshot({ scope, project }) : null;

  let zoteroHealth = null;
  let zoteroOfflineError = null;
  try {
    zoteroHealth = await client.health();
  } catch (err) {
    zoteroOfflineError = err?.message || "Zotero is offline";
  }

  let semanticStatus = null;
  if (zoteroHealth) {
    try {
      const stRes = await callUpstreamWithRetry("zotweave_semantic_status", {});
      semanticStatus = parseToolPayload(stRes);
    } catch {
      semanticStatus = null;
    }
  }

  let collections = cachedCollections.items;
  if (zoteroHealth && (includeCollections || Date.now() - cachedCollections.ts > 60_000)) {
    try {
      const colRes = await callUpstreamWithRetry("zotweave_list_collections", {});
      const parsed = parseToolPayload(colRes);
      const list = Array.isArray(parsed?.collections) ? parsed.collections : Array.isArray(parsed) ? parsed : [];
      collections = list.map((c) => ({
        key: String(c.key || c.collectionKey || ""),
        name: String(c.name || ""),
        parentCollection: c.parentCollection || null,
        itemCount: Number(c.itemCount ?? c.numItems ?? 0),
      }));
      cachedCollections = { ts: Date.now(), items: collections };
    } catch {
      // Keep cached collections
    }
  }

  return {
    ok: true,
    generatedAt: Date.now(),
    scope,
    filterProject: project || "",
    ...(base || {
      sessionId: "",
      activeProject: "Default",
      activeCollectionKey: "",
      projects: [],
      stats: {
        totalCalls: 0,
        searchCalls: 0,
        semanticCalls: 0,
        readCalls: 0,
        citeCalls: 0,
        writeCalls: 0,
        errorCalls: 0,
        uniquePapers: 0,
        avgLatencyMs: 0,
      },
      papers: [],
      events: [],
    }),
    zoteroOnline: Boolean(zoteroHealth),
    zoteroOfflineError,
    zoteroHealth,
    semanticStatus,
    collections,
  };
}

function openZoteroItemUri(itemKey) {
  return new Promise((resolve, reject) => {
    const clean = String(itemKey || "").trim();
    if (!/^[A-Za-z0-9]{4,16}$/.test(clean)) {
      reject(new Error(`Invalid Zotero itemKey: '${clean}'`));
      return;
    }
    const uri = `zotero://select/library/items/${clean}`;
    const platform = process.platform;
    const cmd = platform === "darwin" ? "open" : platform === "win32" ? "cmd" : "xdg-open";
    const args = platform === "win32" ? ["/c", "start", "", uri] : [uri];
    execFile(cmd, args, (err) => {
      if (err) reject(err);
      else resolve(uri);
    });
  });
}

async function handleUiToolCall(toolName, toolArgs) {
  const args = toolArgs && typeof toolArgs === "object" ? toolArgs : {};

  if (toolName === "zotweave_live") {
    if (activityStore && typeof args.project === "string" && args.project.trim()) {
      activityStore.setProject(args.project.trim(), typeof args.collectionKey === "string" ? args.collectionKey : "");
    }
    const snap = await buildLiveSnapshot({ scope: "all", includeCollections: true });
    const payload = {
      ...snap,
      initialTab: typeof args.tab === "string" ? args.tab : "papers",
      focusItemKey: typeof args.focusItemKey === "string" ? args.focusItemKey.trim() : null,
    };
    const summary =
      `ZotWeave Live ready — Zotero ${snap.zoteroOnline ? `online (v${snap.zoteroHealth?.zoteroVersion || "?"})` : "offline"}, ` +
      `${snap.stats.uniquePapers} unique papers touched across ${snap.stats.totalCalls} calls` +
      (snap.semanticStatus?.index
        ? `, semantic index: ${snap.semanticStatus.index.indexedItems} items (${snap.semanticStatus.index.totalVectors} Int8 vectors, ${snap.semanticStatus.index.dbSizeMB} MB).`
        : ".");
    return structuredResult(payload, summary);
  }

  if (toolName === "zotweave_ui_snapshot") {
    const snap = await buildLiveSnapshot({
      scope: typeof args.scope === "string" ? args.scope : "all",
      project: typeof args.project === "string" ? args.project : "",
      includeCollections: Boolean(args.includeCollections),
    });
    return structuredResult(snap);
  }

  if (toolName === "zotweave_ui_search") {
    const query = String(args.query || "").trim();
    if (!query) return errorResult("Search query is empty");
    const mode = String(args.mode || "hybrid");
    const limit = Math.min(Math.max(Number(args.limit) || 15, 1), 40);
    const t0 = Date.now();
    let upstreamTool = "zotweave_semantic_search";
    let upstreamArgs = { query, limit };
    if (mode === "hybrid" || mode === "semantic") {
      upstreamTool = "zotweave_semantic_search";
      upstreamArgs = { query, hybrid: mode === "hybrid", limit };
      if (args.collectionKey) upstreamArgs.collectionKey = String(args.collectionKey);
      if (typeof args.yearFrom === "number") upstreamArgs.yearFrom = args.yearFrom;
      if (typeof args.yearTo === "number") upstreamArgs.yearTo = args.yearTo;
    } else if (mode === "fulltext") {
      upstreamTool = "zotweave_search_fulltext";
      upstreamArgs = { query, limit };
      if (args.collectionKey) upstreamArgs.collectionKey = String(args.collectionKey);
    } else {
      upstreamTool = "zotweave_search";
      upstreamArgs = { query, limit };
      if (args.collectionKey) upstreamArgs.collectionKey = String(args.collectionKey);
      if (typeof args.yearFrom === "number") upstreamArgs.yearFrom = args.yearFrom;
      if (typeof args.yearTo === "number") upstreamArgs.yearTo = args.yearTo;
    }

    try {
      const res = await callUpstreamWithRetry(upstreamTool, upstreamArgs);
      const durationMs = Date.now() - t0;
      const isErr = Boolean(res?.isError);
      if (activityStore) {
        activityStore.recordToolCall({
          toolName: upstreamTool,
          toolArgs: upstreamArgs,
          result: res,
          durationMs,
          isError: isErr,
          source: "ui",
        });
      }
      const parsed = parseToolPayload(res) || {};
      const results = Array.isArray(parsed.results) ? parsed.results : Array.isArray(parsed.items) ? parsed.items : [];
      return structuredResult({
        ok: !isErr,
        mode,
        query,
        durationMs,
        count: results.length,
        results,
        error: isErr ? res?.content?.[0]?.text || "Search failed" : null,
      });
    } catch (err) {
      return errorResult(err?.message || String(err));
    }
  }

  if (toolName === "zotweave_ui_item_detail") {
    const itemKey = String(args.itemKey || "").trim();
    if (!itemKey) return errorResult("itemKey is required");
    try {
      const [itemRes, annRes, citeRes] = await Promise.all([
        callUpstreamWithRetry("zotweave_get_item", { itemKey }).catch(() => null),
        callUpstreamWithRetry("zotweave_get_annotations", { itemKey }).catch(() => null),
        callUpstreamWithRetry("zotweave_export_citation", { itemKeys: [itemKey], format: "bibtex" }).catch(() => null),
      ]);
      const itemData = parseToolPayload(itemRes);
      const annData = parseToolPayload(annRes);
      const citeData = parseToolPayload(citeRes);
      return structuredResult({
        ok: Boolean(itemData),
        itemKey,
        item: itemData,
        annotations: annData?.annotations || [],
        annotationTotal: annData?.total || 0,
        bibtex: citeData?.formatted || citeData?.citation || citeData?.bibtex || (typeof citeRes?.content?.[0]?.text === "string" ? citeRes.content[0].text : ""),
      });
    } catch (err) {
      return errorResult(err?.message || String(err));
    }
  }

  if (toolName === "zotweave_ui_open_zotero") {
    try {
      const uri = await openZoteroItemUri(args.itemKey);
      return structuredResult({ ok: true, uri });
    } catch (err) {
      return errorResult(err?.message || String(err));
    }
  }

  if (toolName === "zotweave_ui_index_action") {
    try {
      const res = await callUpstreamWithRetry("zotweave_manage_index", { action: String(args.action || "build") });
      const parsed = parseToolPayload(res);
      return structuredResult({ ok: !res?.isError, data: parsed, raw: res?.content?.[0]?.text || "" });
    } catch (err) {
      return errorResult(err?.message || String(err));
    }
  }

  if (toolName === "zotweave_ui_set_project") {
    if (!activityStore) return errorResult("Activity store is disabled");
    const state = activityStore.setProject(args.project, args.collectionKey || "");
    return structuredResult({
      ok: true,
      activeProject: state.activeProject,
      activeCollectionKey: state.activeCollectionKey,
      projects: Object.values(state.projects || {}),
    });
  }

  if (toolName === "zotweave_ui_clear_activity") {
    if (activityStore) activityStore.clearAll();
    const snap = await buildLiveSnapshot({ scope: "all" });
    return structuredResult(snap);
  }

  return errorResult(`Unknown UI tool: '${toolName}'`);
}

const UI_TOOL_NAMES = new Set(getUiToolDefinitions().map((t) => t.name));

async function handleMessage(msg) {
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") {
    if (msg && msg.id !== undefined) {
      writeStdout({
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32600, message: "Invalid JSON-RPC request" },
      });
    }
    return;
  }

  const isNotification = msg.id === undefined;

  // Handle initialize locally if Zotero is offline so the AI host does not permanently fail the server.
  if (msg.method === "initialize") {
    const requestedVersion =
      typeof msg.params?.protocolVersion === "string"
        ? msg.params.protocolVersion
        : CLIENT_PROTOCOL_VERSION;
    try {
      const upstream = await client.sendRpc(msg);
      if (upstream && !isNotification) {
        if (cliOpts.enableUi && upstream.result) {
          upstream.result.capabilities = {
            ...(upstream.result.capabilities || {}),
            tools: { ...(upstream.result.capabilities?.tools || {}), listChanged: false },
            resources: { listChanged: false },
          };
        }
        writeStdout({ ...upstream, id: msg.id });
        client.initialized = true;
        return;
      }
    } catch (err) {
      logErr(`Zotero unreachable during initialize, falling back to lazy init: ${err.message}`);
    }
    if (!isNotification) {
      writeStdout({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion: requestedVersion,
          capabilities: {
            tools: { listChanged: false },
            ...(cliOpts.enableUi ? { resources: { listChanged: false } } : {}),
          },
          serverInfo: { name: "zotweave", version: "0.0.1" },
          instructions:
            "ZotWeave bridge is ready. Launch Zotero with the ZotWeave plugin enabled if tools report Zotero offline.",
        },
      });
    }
    return;
  }

  if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") {
    if (client.sessionId) {
      try {
        await client.sendRpc(msg);
      } catch {
        // Ignore
      }
    }
    return;
  }

  if (msg.method === "ping") {
    if (!isNotification) {
      writeStdout({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
    return;
  }

  if (msg.method === "tools/list") {
    const uiTools = cliOpts.enableUi ? getUiToolDefinitions() : [];
    try {
      const upstreamTools = await client.listTools();
      if (!isNotification) {
        writeStdout({ jsonrpc: "2.0", id: msg.id, result: { tools: [...upstreamTools, ...uiTools] } });
      }
    } catch (err) {
      logErr(`tools/list error: ${err.message}`);
      if (!isNotification) {
        // Surface a diagnostic status tool (plus UI tools when enabled) so the host remains usable offline
        writeStdout({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            tools: [
              {
                name: "zotweave_status",
                description:
                  "Check ZotWeave connection status to local Zotero desktop app (Zotero was offline when tools were queried).",
                inputSchema: { type: "object", properties: {}, additionalProperties: false },
              },
              ...uiTools,
            ],
          },
        });
      }
    }
    return;
  }

  if (msg.method === "tools/call") {
    const toolName = String(msg.params?.name || "");
    const toolArgs = msg.params?.arguments || {};

    if (cliOpts.enableUi && UI_TOOL_NAMES.has(toolName)) {
      const uiRes = await handleUiToolCall(toolName, toolArgs);
      if (!isNotification) {
        writeStdout({ jsonrpc: "2.0", id: msg.id, result: uiRes });
      }
      return;
    }

    if (toolName === "zotweave_status") {
      try {
        const health = await client.health();
        writeStdout({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            isError: false,
            content: [{ type: "text", text: JSON.stringify(health, null, 2) }],
          },
        });
      } catch (err) {
        writeStdout({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            isError: true,
            content: [{ type: "text", text: err.message }],
          },
        });
      }
      return;
    }

    const t0 = Date.now();
    try {
      const result = await callUpstreamWithRetry(toolName, toolArgs);
      if (activityStore) {
        activityStore.recordToolCall({
          toolName,
          toolArgs,
          result,
          durationMs: Date.now() - t0,
          isError: Boolean(result?.isError),
          source: "agent",
        });
      }
      if (!isNotification) {
        writeStdout({ jsonrpc: "2.0", id: msg.id, result });
      }
    } catch (err2) {
      const errRes = {
        isError: true,
        content: [{ type: "text", text: err2.message }],
      };
      if (activityStore) {
        activityStore.recordToolCall({
          toolName,
          toolArgs,
          result: errRes,
          durationMs: Date.now() - t0,
          isError: true,
          source: "agent",
        });
      }
      if (!isNotification) {
        writeStdout({ jsonrpc: "2.0", id: msg.id, result: errRes });
      }
    }
    return;
  }

  if (msg.method === "resources/list") {
    if (!isNotification) {
      const resources = cliOpts.enableUi
        ? [
            {
              uri: APP_URI,
              name: "ZotWeave Live",
              description: "Live Zotero literature dashboard, search workbench, and semantic index monitor.",
              mimeType: APP_MIME,
              _meta: { ui: { prefersBorder: false } },
            },
          ]
        : [];
      writeStdout({ jsonrpc: "2.0", id: msg.id, result: { resources } });
    }
    return;
  }

  if (msg.method === "resources/read") {
    if (!isNotification) {
      const uri = String(msg.params?.uri || "");
      if (cliOpts.enableUi && uri === APP_URI) {
        try {
          const html = readUiHtml();
          writeStdout({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              contents: [
                {
                  uri: APP_URI,
                  mimeType: APP_MIME,
                  text: html,
                  _meta: { ui: { prefersBorder: false } },
                },
              ],
            },
          });
        } catch (err) {
          writeStdout({
            jsonrpc: "2.0",
            id: msg.id,
            error: { code: -32603, message: err?.message || String(err) },
          });
        }
      } else {
        writeStdout({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32002, message: `Resource not found: '${uri}'` },
        });
      }
    }
    return;
  }

  if (msg.method === "prompts/list") {
    if (!isNotification) writeStdout({ jsonrpc: "2.0", id: msg.id, result: { prompts: [] } });
    return;
  }

  if (!isNotification) {
    writeStdout({
      jsonrpc: "2.0",
      id: msg.id,
      error: { code: -32601, message: `Method not found: '${msg.method}'` },
    });
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

// Process messages in arrival order and wait for all in-flight RPCs before exiting on EOF.
let pending = Promise.resolve();

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    writeStdout({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    return;
  }
  pending = pending
    .then(() => handleMessage(parsed))
    .catch((err) => {
      logErr(`Unhandled error: ${err?.stack || err}`);
      if (parsed && parsed.id !== undefined) {
        writeStdout({
          jsonrpc: "2.0",
          id: parsed.id,
          error: { code: -32603, message: err?.message || String(err) },
        });
      }
    });
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await pending;
  } catch {
    // Ignore
  }
  await client.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
rl.on("close", () => {
  shutdown().catch(() => process.exit(0));
});
