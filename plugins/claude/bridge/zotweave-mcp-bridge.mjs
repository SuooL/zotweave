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
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function loadCoreClient() {
  const candidates = [
    path.resolve(__dirname, "./client.mjs"),
    path.resolve(__dirname, "../../core/src/client.mjs"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return import(pathToFileURL(p).href);
    }
  }
  throw new Error("Could not locate ZotWeave core client.mjs");
}

const { ZotWeaveClient, CLIENT_PROTOCOL_VERSION } = await loadCoreClient();

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--url" && argv[i + 1]) opts.endpoint = argv[++i];
    else if (a.startsWith("--url=")) opts.endpoint = a.slice("--url=".length);
    else if (a === "--token" && argv[i + 1]) opts.token = argv[++i];
    else if (a.startsWith("--token=")) opts.token = a.slice("--token=".length);
    else if (a === "--mode" && argv[i + 1]) opts.mode = argv[++i];
    else if (a.startsWith("--mode=")) opts.mode = a.slice("--mode=".length);
  }
  return opts;
}

const cliOpts = parseCliArgs(process.argv.slice(2));
const client = new ZotWeaveClient({
  ...cliOpts,
  clientInfo: { name: "zotweave-mcp-bridge", version: "0.0.1" },
});

function writeStdout(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function logErr(msg) {
  if (process.env.ZOTWEAVE_DEBUG === "1") {
    process.stderr.write(`[zotweave-bridge] ${msg}\n`);
  }
}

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
          capabilities: { tools: { listChanged: false } },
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
    try {
      const tools = await client.listTools();
      if (!isNotification) {
        writeStdout({ jsonrpc: "2.0", id: msg.id, result: { tools } });
      }
    } catch (err) {
      logErr(`tools/list error: ${err.message}`);
      if (!isNotification) {
        // Surface a diagnostic status tool so the agent can explain how to start Zotero cleanly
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

    try {
      const result = await client.callTool(toolName, toolArgs);
      if (!isNotification) {
        writeStdout({ jsonrpc: "2.0", id: msg.id, result });
      }
    } catch (err) {
      // Retry once with fresh session if Zotero restarted
      client.sessionId = null;
      client.initialized = false;
      try {
        const result = await client.callTool(toolName, toolArgs);
        if (!isNotification) {
          writeStdout({ jsonrpc: "2.0", id: msg.id, result });
        }
      } catch (err2) {
        if (!isNotification) {
          writeStdout({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              isError: true,
              content: [{ type: "text", text: err2.message }],
            },
          });
        }
      }
    }
    return;
  }

  if (msg.method === "resources/list") {
    if (!isNotification) writeStdout({ jsonrpc: "2.0", id: msg.id, result: { resources: [] } });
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
