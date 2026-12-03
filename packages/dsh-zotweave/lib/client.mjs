import http from "node:http";
import https from "node:https";

export const DEFAULT_ZOTWEAVE_URL = "http://127.0.0.1:23121/mcp";
export const CLIENT_PROTOCOL_VERSION = "2025-03-26";

const keepAliveHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 8, keepAliveMsecs: 15000 });
const keepAliveHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8, keepAliveMsecs: 15000 });

const WRITE_TOOL_NAMES = new Set([
  "zotweave_add_by_identifier",
  "zotweave_create_item",
  "zotweave_update_item",
  "zotweave_manage_tags",
  "zotweave_upsert_note",
  "zotweave_manage_collection",
  "zotweave_trash_items",
]);

/**
 * Perform a direct HTTP(S) request using Node's native http/https modules.
 * Deliberately bypasses HTTP_PROXY / HTTPS_PROXY so loopback 127.0.0.1 calls
 * always reach Zotero directly even inside proxied terminals or sandboxes.
 */
export function rawHttpRequest(urlString, { method = "GET", headers = {}, body = "", timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlString);
    } catch (err) {
      reject(new Error(`Invalid ZotWeave URL '${urlString}': ${err.message}`));
      return;
    }

    const isHttps = parsed.protocol === "https:";
    const transport = isHttps ? https : http;
    const bodyBuf = body ? Buffer.from(body, "utf8") : Buffer.alloc(0);

    const reqHeaders = {
      Host: parsed.host,
      Accept: "application/json, text/event-stream",
      ...headers,
    };
    if (bodyBuf.byteLength > 0 || method === "POST") {
      reqHeaders["Content-Length"] = String(bodyBuf.byteLength);
    }

    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method,
        headers: reqHeaders,
        timeout: timeoutMs,
        agent: isHttps ? keepAliveHttpsAgent : keepAliveHttpAgent,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const outHeaders = {};
          for (const [k, v] of Object.entries(res.headers || {})) {
            outHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
          }
          resolve({
            status: res.statusCode || 0,
            headers: outHeaders,
            body: text,
          });
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error(`ZotWeave request timed out after ${timeoutMs}ms (${urlString})`));
    });
    req.on("error", (err) => {
      reject(err);
    });

    if (bodyBuf.byteLength > 0) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

export class ZotWeaveClient {
  constructor(options = {}) {
    this.endpoint = String(options.endpoint || process.env.ZOTWEAVE_URL || DEFAULT_ZOTWEAVE_URL).trim();
    this.token = String(options.token ?? process.env.ZOTWEAVE_TOKEN ?? "").trim();
    this.mode = String(options.mode || process.env.ZOTWEAVE_MODE || "readwrite").trim().toLowerCase();
    this.timeoutMs = Number(options.timeoutMs || process.env.ZOTWEAVE_TIMEOUT_MS || 30000);
    this.clientInfo = options.clientInfo || { name: "zotweave-client", version: "0.0.1" };
    this.sessionId = null;
    this.nextId = 1;
    this.initialized = false;
  }

  getHealthUrl() {
    const u = new URL(this.endpoint);
    u.pathname = "/health";
    u.search = "";
    return u.toString();
  }

  buildHeaders(extra = {}) {
    const headers = {
      "Content-Type": "application/json",
      ...extra,
    };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    if (this.sessionId) {
      headers["Mcp-Session-Id"] = this.sessionId;
    }
    return headers;
  }

  formatConnectionError(err) {
    const code = err?.code || "";
    if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "ENOTFOUND") {
      return new Error(
        `Cannot reach ZotWeave at ${this.endpoint} (${code}). ` +
          `Please make sure Zotero is running and the ZotWeave plugin is installed & enabled (Zotero Preferences → ZotWeave).`
      );
    }
    return err instanceof Error ? err : new Error(String(err));
  }

  async health() {
    try {
      const res = await rawHttpRequest(this.getHealthUrl(), {
        method: "GET",
        headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
        timeoutMs: Math.min(this.timeoutMs, 5000),
      });
      if (res.status !== 200) {
        throw new Error(`ZotWeave health check failed with HTTP ${res.status}: ${res.body}`);
      }
      return JSON.parse(res.body);
    } catch (err) {
      throw this.formatConnectionError(err);
    }
  }

  async sendRpc(message) {
    try {
      const res = await rawHttpRequest(this.endpoint, {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify(message),
        timeoutMs: this.timeoutMs,
      });

      if (res.headers["mcp-session-id"]) {
        this.sessionId = res.headers["mcp-session-id"];
      }

      if (res.status === 202) {
        return null;
      }

      if (res.status === 401) {
        throw new Error(
          `ZotWeave returned HTTP 401 Unauthorized. Set ZOTWEAVE_TOKEN to match the Bearer token configured in Zotero Preferences → ZotWeave.`
        );
      }

      if (res.status < 200 || res.status >= 300) {
        throw new Error(`ZotWeave HTTP ${res.status}: ${res.body || "(empty body)"}`);
      }

      if (!res.body.trim()) return null;
      return JSON.parse(res.body);
    } catch (err) {
      throw this.formatConnectionError(err);
    }
  }

  async ensureInitialized() {
    if (this.initialized && this.sessionId) return;
    const initRes = await this.sendRpc({
      jsonrpc: "2.0",
      id: this.nextId++,
      method: "initialize",
      params: {
        protocolVersion: CLIENT_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: this.clientInfo,
      },
    });
    if (initRes?.error) {
      throw new Error(`ZotWeave initialize failed: ${initRes.error.message}`);
    }
    await this.sendRpc({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    this.initialized = true;
    return initRes?.result;
  }

  async listTools() {
    await this.ensureInitialized();
    const res = await this.sendRpc({
      jsonrpc: "2.0",
      id: this.nextId++,
      method: "tools/list",
      params: {},
    });
    if (res?.error) {
      throw new Error(`tools/list failed: ${res.error.message}`);
    }
    return res?.result?.tools || [];
  }

  async callTool(name, args = {}) {
    if (this.mode === "readonly" && WRITE_TOOL_NAMES.has(name)) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Blocked by client-side readonly mode (ZOTWEAVE_MODE=readonly): cannot execute '${name}'.`,
          },
        ],
      };
    }

    await this.ensureInitialized();
    const res = await this.sendRpc({
      jsonrpc: "2.0",
      id: this.nextId++,
      method: "tools/call",
      params: {
        name,
        arguments: args || {},
      },
    });
    if (res?.error) {
      throw new Error(`tools/call('${name}') failed: ${res.error.message}`);
    }
    return res?.result;
  }

  async close() {
    if (!this.sessionId) return;
    const sid = this.sessionId;
    this.sessionId = null;
    this.initialized = false;
    try {
      await rawHttpRequest(this.endpoint, {
        method: "DELETE",
        headers: {
          "Mcp-Session-Id": sid,
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        timeoutMs: 3000,
      });
    } catch {
      // Ignore cleanup errors
    }
  }
}
