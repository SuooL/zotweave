import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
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
