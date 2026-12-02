import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { McpHttpHandler } from "../zotero-plugin/src/server/mcp-handler.ts";
import { resolveContentLimits } from "../zotero-plugin/src/types.ts";
import { computeRelevanceScore, extractSnippets } from "../zotero-plugin/src/utils/formatters.ts";
import { htmlToPlainText, markdownToZoteroHtml } from "../zotero-plugin/src/utils/markdown.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("zotero-plugin/manifest.json satisfies Zotero 7-10 mandatory extension fields", () => {
  const manifestPath = path.resolve(__dirname, "../zotero-plugin/manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.manifest_version, 2);
  assert.ok(manifest.applications?.zotero?.id, "applications.zotero.id is required by Zotero");
  assert.match(
    String(manifest.applications?.zotero?.update_url || ""),
    /^https:\/\//,
    "applications.zotero.update_url is required by Zotero 7-10 Extension.sys.mjs"
  );
  assert.ok(manifest.applications?.zotero?.strict_min_version, "strict_min_version required");
  assert.ok(manifest.applications?.zotero?.strict_max_version, "strict_max_version required");
  assert.ok(
    !String(manifest.applications.zotero.strict_min_version).includes("*"),
    "strict_min_version must not contain '*'"
  );
});

test("markdownToZoteroHtml converts headings, lists, code, links, tables and escapes HTML", () => {
  const md = [
    "# Paper Summary",
    "",
    "Key **finding** with `inline <tag>` and [link](https://example.com).",
    "",
    "- First point",
    "- Second *point*",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    "| AUC | 0.94 |",
    "",
    "```python",
    "x = 1 < 2",
    "```",
  ].join("\n");

  const html = markdownToZoteroHtml(md);
  assert.match(html, /^<div data-schema-version="9">/);
  assert.match(html, /<h1>Paper Summary<\/h1>/);
  assert.match(html, /<strong>finding<\/strong>/);
  assert.match(html, /<code>inline &lt;tag&gt;<\/code>/);
  assert.match(html, /<a href="https:\/\/example\.com">link<\/a>/);
  assert.match(html, /<ul><li>First point<\/li><li>Second <em>point<\/em><\/li><\/ul>/);
  assert.match(html, /<table><thead><tr><th>Metric<\/th><th>Value<\/th><\/tr><\/thead>/);
  assert.match(html, /<pre><code class="language-python">x = 1 &lt; 2<\/code><\/pre>/);

  const plain = htmlToPlainText(html);
  assert.match(plain, /Paper Summary/);
  assert.match(plain, /- First point/);
});

test("relevance scoring and snippet extraction rank exact matches higher", () => {
  const sExact = computeRelevanceScore(
    { title: "Attention Is All You Need", creators: ["Ashish Vaswani"], year: "2017" },
    "Attention Is All You Need"
  );
  const sPartial = computeRelevanceScore(
    { title: "Survey of Neural Models", abstract: "Discusses attention mechanisms briefly", year: "2020" },
    "Attention Is All You Need"
  );
  assert.ok(sExact > sPartial);

  const snippets = extractSnippets(
    "Introduction text. Here we propose a novel transformer attention architecture for clinical triage. Conclusion text.",
    "transformer attention",
    2,
    40
  );
  assert.equal(snippets.length, 1);
  assert.match(snippets[0], /transformer attention/i);
});

test("McpHttpHandler enforces MCP 2025-03-26 Streamable HTTP, security, and readonly/trash guards", async () => {
  let config = {
    enabled: true,
    port: 23121,
    mode: "readwrite",
    allowTrash: false,
    authToken: "secret-token",
    maxContentChars: 24000,
    debug: false,
  };

  const tools = [
    {
      name: "zotweave_search",
      description: "Search",
      category: "search",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { type: "object", properties: {} },
      async handler(args) {
        return { echoed: args.query };
      },
    },
    {
      name: "zotweave_upsert_note",
      description: "Write note",
      category: "write",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: { type: "object", properties: {} },
      async handler() {
        return { ok: true };
      },
    },
    {
      name: "zotweave_trash_items",
      description: "Trash",
      category: "trash",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: { type: "object", properties: {} },
      async handler() {
        return { trashed: true };
      },
    },
  ];

  const handler = new McpHttpHandler({
    pluginVersion: "0.1.0",
    getConfig: () => config,
    getTools: () => tools,
    getHealth: async () => ({ zoteroVersion: "10.0.9", librariesCount: 3 }),
  });

  // 1. DNS rebinding host rejection
  const badHost = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "evil.example.com" },
    body: "{}",
  });
  assert.equal(badHost.status, 403);

  // 2. Bearer auth rejection
  const unauth = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "127.0.0.1:23121" },
    body: "{}",
  });
  assert.equal(unauth.status, 401);

  const authHeaders = {
    host: "127.0.0.1:23121",
    authorization: "Bearer secret-token",
  };

  // 3. GET /mcp -> strict 405
  const getMcp = await handler.handleHttp({
    method: "GET",
    path: "/mcp",
    queryString: "",
    headers: authHeaders,
    body: "",
  });
  assert.equal(getMcp.status, 405);
  assert.equal(getMcp.headers["Allow"], "POST, DELETE");

  // 4. initialize -> 200 with negotiated 2025-03-26 & Mcp-Session-Id
  const initRes = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: authHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    }),
  });
  assert.equal(initRes.status, 200);
  const sid = initRes.headers["Mcp-Session-Id"];
  assert.ok(sid && sid.startsWith("zw-"));
  const initJson = JSON.parse(initRes.body);
  assert.equal(initJson.result.protocolVersion, "2025-03-26");

  // 5. notifications/initialized -> 202 Accepted empty body
  const notifRes = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  });
  assert.equal(notifRes.status, 202);
  assert.equal(notifRes.body, "");

  // 6. Trash blocked when allowTrash=false
  const trashBlocked = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "zotweave_trash_items", arguments: {} },
    }),
  });
  assert.equal(JSON.parse(trashBlocked.body).result.isError, true);

  // 7. Write blocked in readonly mode
  config = { ...config, mode: "readonly" };
  const writeBlocked = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "zotweave_upsert_note", arguments: {} },
    }),
  });
  assert.equal(JSON.parse(writeBlocked.body).result.isError, true);

  // 8. DELETE /mcp cleans up session
  const delRes = await handler.handleHttp({
    method: "DELETE",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: "",
  });
  assert.equal(delRes.status, 204);
  assert.equal(handler.getSessionCount(), 0);
});

test("Remote access Host/Token enforcement and content presets", async () => {
  // Content presets
  const baseCfg = {
    enabled: true,
    port: 23121,
    allowRemote: true,
    requireAuthForRemote: true,
    mode: "readwrite",
    allowTrash: false,
    authToken: "",
    debug: false,
    contentPreset: "minimal",
    maxContentChars: 9999,
    defaultSearchLimit: 22,
    maxAttachments: 7,
    maxNotes: 6,
    maxAnnotations: 33,
    includeWebpageSnapshots: false,
    includeMetadata: true,
    compressWhitespace: true,
  };
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "minimal" }).maxContentChars, 1500);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "preview" }).maxContentChars, 4000);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "standard" }).maxContentChars, 12000);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "complete" }).maxContentChars, 60000);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "custom" }).maxContentChars, 9999);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "custom" }).defaultSearchLimit, 22);

  let cfg = { ...baseCfg };
  const handler = new McpHttpHandler({
    pluginVersion: "0.1.0",
    getConfig: () => cfg,
    getTools: () => [],
    getHealth: async () => ({}),
  });

  // Remote Host without configured token must be rejected when requireAuthForRemote=true
  const noTok = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "192.168.1.42:23121" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  assert.equal(noTok.status, 401);

  // Remote Host with valid Bearer token succeeds
  cfg = { ...cfg, authToken: "lan-secret" };
  const okRemote = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "192.168.1.42:23121", authorization: "Bearer lan-secret" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  assert.equal(okRemote.status, 200);
});
