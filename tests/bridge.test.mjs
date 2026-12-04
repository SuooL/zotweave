import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { McpHttpHandler } from "../zotero-plugin/src/server/mcp-handler.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bridgePath = path.resolve(__dirname, "../packages/mcp-bridge/bin/zotweave-mcp-bridge.mjs");

function startMockZoteroServer() {
  const handler = new McpHttpHandler({
    pluginVersion: "0.1.0-test",
    getConfig: () => ({
      enabled: true,
      port: 0,
      mode: "readwrite",
      allowTrash: false,
      authToken: "",
      maxContentChars: 24000,
      debug: false,
    }),
    getTools: () => [
      {
        name: "zotweave_search",
        description: "Mock search",
        category: "search",
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        inputSchema: { type: "object", properties: { query: { type: "string" } } },
        async handler(args) {
          return { total: 1, items: [{ itemKey: "ABC12345", title: `Hit for ${args.query}` }] };
        },
      },
    ],
    getHealth: async () => ({ zoteroVersion: "10.0.9-mock", librariesCount: 2 }),
  });

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const out = await handler.handleHttp({
        method: req.method || "GET",
        path: (req.url || "/").split("?")[0],
        queryString: (req.url || "").split("?")[1] || "",
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(out.status, out.statusText, out.headers);
      res.end(out.body);
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/mcp` });
    });
  });
}

test("Stdio bridge completes full MCP initialize, tools/list, and tools/call against mock ZotWeave server", async () => {
  const { server, url } = await startMockZoteroServer();
  try {
    const proc = spawn(process.execPath, [bridgePath, "--url", url], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const responses = [];
    let buf = "";
    const waitForCount = (n) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${n} responses; got ${responses.length}`)), 5000);
        const check = () => {
          if (responses.length >= n) {
            clearTimeout(timer);
            resolve();
          }
        };
        proc.stdout.on("data", (chunk) => {
          buf += chunk.toString("utf8");
          let idx;
          while ((idx = buf.indexOf("\n")) !== -1) {
            const line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (line) responses.push(JSON.parse(line));
          }
          check();
        });
        check();
      });

    const send = (obj) => proc.stdin.write(JSON.stringify(obj) + "\n");

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "zotweave_search", arguments: { query: "mamba" } },
    });

    await waitForCount(3);
    proc.stdin.end();

    assert.equal(responses[0].id, 1);
    assert.equal(responses[0].result.protocolVersion, "2025-03-26");
    assert.equal(responses[1].id, 2);
    assert.equal(responses[1].result.tools[0].name, "zotweave_search");
    assert.equal(responses[2].id, 3);
    assert.match(responses[2].result.content[0].text, /Hit for mamba/);
  } finally {
    server.close();
  }
});

test("Stdio bridge with --enable-ui serves ZotWeave Live MCP App, captures telemetry, and enforces UI tool guards", async () => {
  const { server, url } = await startMockZoteroServer();
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "zotweave-live-test-"));
  const uiHtmlPath = path.resolve(__dirname, "../plugins/antigravity/ui/app.html");
  try {
    const proc = spawn(
      process.execPath,
      [bridgePath, "--url", url, "--enable-ui", `--data-dir=${tmpData}`, `--ui-html=${uiHtmlPath}`],
      { stdio: ["pipe", "pipe", "pipe"] }
    );

    const responses = [];
    let buf = "";
    const waitForCount = (n) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${n} responses; got ${responses.length}`)), 5000);
        const check = () => {
          if (responses.length >= n) {
            clearTimeout(timer);
            resolve();
          }
        };
        proc.stdout.on("data", (chunk) => {
          buf += chunk.toString("utf8");
          let idx;
          while ((idx = buf.indexOf("\n")) !== -1) {
            const line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (line) responses.push(JSON.parse(line));
          }
          check();
        });
        check();
      });

    const send = (obj) => proc.stdin.write(JSON.stringify(obj) + "\n");

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "resources/list", params: {} });
    send({ jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: "ui://zotweave-live/app.html" } });
    send({ jsonrpc: "2.0", id: 4, method: "tools/list", params: {} });
    send({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "zotweave_search", arguments: { query: "pathology" } },
    });
    send({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "zotweave_ui_set_project", arguments: { project: "PathFM", collectionKey: "COL12345" } },
    });
    send({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "zotweave_live", arguments: {} },
    });
    send({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "zotweave_ui_open_zotero", arguments: { itemKey: "../bad;rm" } },
    });

    await waitForCount(8);
    proc.stdin.end();

    const byId = new Map(responses.map((r) => [r.id, r]));

    // 1. Initialize advertises resources capability
    assert.ok(byId.get(1).result.capabilities.resources, "Expected resources capability");

    // 2. resources/list advertises ui://zotweave-live/app.html
    const resList = byId.get(2).result.resources;
    assert.equal(resList.length, 1);
    assert.equal(resList[0].uri, "ui://zotweave-live/app.html");
    assert.equal(resList[0].mimeType, "text/html;profile=mcp-app");

    // 3. resources/read returns valid bundled HTML
    const readContent = byId.get(3).result.contents[0];
    assert.equal(readContent.mimeType, "text/html;profile=mcp-app");
    assert.match(readContent.text, /<script>/);
    assert.ok(Buffer.byteLength(readContent.text, "utf8") < 10 * 1024 * 1024);

    // 4. tools/list contains zotweave_live with aux_pane + global entrypoints and app-only UI tools
    const tools = byId.get(4).result.tools;
    const liveTool = tools.find((t) => t.name === "zotweave_live");
    assert.ok(liveTool, "zotweave_live tool must be registered");
    assert.equal(liveTool._meta?.ui?.resourceUri, "ui://zotweave-live/app.html");
    const entryTypes = (liveTool._meta?.["com.google.antigravity/ui"]?.entrypoints || []).map((e) => e.type);
    assert.deepEqual(entryTypes, ["aux_pane", "global"]);

    const snapTool = tools.find((t) => t.name === "zotweave_ui_snapshot");
    assert.deepEqual(snapTool._meta?.ui?.visibility, ["app"]);

    // 6-7. Telemetry captured zotweave_search paper & project state persisted
    const liveRes = byId.get(7).result.structuredContent;
    assert.equal(liveRes.ok, true);
    assert.equal(liveRes.activeProject, "PathFM");
    assert.equal(liveRes.activeCollectionKey, "COL12345");
    assert.equal(liveRes.stats.searchCalls, 1);
    assert.equal(liveRes.stats.uniquePapers, 1);
    assert.equal(liveRes.papers[0].itemKey, "ABC12345");

    // 8. Invalid itemKey rejected safely by zotweave_ui_open_zotero
    assert.equal(byId.get(8).result.isError, true);
    assert.match(byId.get(8).result.content[0].text, /Invalid Zotero itemKey/);
  } finally {
    server.close();
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});
