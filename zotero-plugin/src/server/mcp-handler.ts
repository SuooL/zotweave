import {
  resolveContentLimits,
  type HttpRequestData,
  type HttpResponseData,
  type JsonRpcRequest,
  type ToolDefinition,
  type ZotWeaveConfig,
} from "../types.ts";

export const SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

export const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

export interface McpHandlerOptions {
  pluginVersion: string;
  getConfig: () => ZotWeaveConfig;
  getTools: () => ToolDefinition[];
  getHealth: () => Promise<Record<string, unknown>>;
}

interface SessionInfo {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  protocolVersion: string;
  clientInfo?: Record<string, unknown>;
}

const LOOPBACK_HOST_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const LOOPBACK_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;

function makeSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `zw-${ts}-${rand}`;
}

function jsonResponse(
  status: number,
  statusText: string,
  payload: unknown,
  extraHeaders: Record<string, string> = {}
): HttpResponseData {
  return {
    status,
    statusText,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  };
}

function rpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  data?: unknown
): Record<string, unknown> {
  const err: Record<string, unknown> = { code, message };
  if (data !== undefined) err.data = data;
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: err,
  };
}

/**
 * Pure, spec-compliant MCP Streamable HTTP (2025-03-26+) router.
 * Free of Gecko/Zotero globals so it can be thoroughly unit-tested in Node.js.
 */
export class McpHttpHandler {
  private sessions = new Map<string, SessionInfo>();
  private opts: McpHandlerOptions;

  constructor(opts: McpHandlerOptions) {
    this.opts = opts;
  }

  public getSessionCount(): number {
    this.pruneSessions();
    return this.sessions.size;
  }

  private pruneSessions(): void {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const [id, session] of this.sessions.entries()) {
      if (session.lastSeenAt < cutoff) {
        this.sessions.delete(id);
      }
    }
  }

  private normalizeHeaders(headers: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers || {})) {
      out[k.toLowerCase()] = v;
    }
    return out;
  }

  public async handleHttp(req: HttpRequestData): Promise<HttpResponseData> {
    const headers = this.normalizeHeaders(req.headers);
    const method = (req.method || "GET").toUpperCase();
    const path = (req.path || "/").replace(/\/+$/, "") || "/";
    const config = this.opts.getConfig();

    // 1. DNS rebinding / remote access Host & Origin enforcement
    const host = headers["host"] || "";
    const isLoopbackHost = !host || LOOPBACK_HOST_RE.test(host);

    if (!config.allowRemote) {
      if (!isLoopbackHost) {
        return jsonResponse(403, "Forbidden", {
          error:
            "Forbidden Host header: ZotWeave only accepts loopback connections unless 'Allow remote access' is enabled in Zotero Preferences → ZotWeave.",
        });
      }
      const origin = headers["origin"];
      if (origin && !LOOPBACK_ORIGIN_RE.test(origin)) {
        return jsonResponse(403, "Forbidden", {
          error: "Forbidden Origin header: cross-origin web requests are blocked.",
        });
      }
    } else {
      // Even with remote access enabled, reject arbitrary cross-origin browser requests unless Bearer auth is presented.
      const origin = headers["origin"];
      const hasAuth = Boolean(headers["authorization"]);
      if (origin && !LOOPBACK_ORIGIN_RE.test(origin) && !hasAuth) {
        return jsonResponse(403, "Forbidden", {
          error: "Forbidden Origin header: remote browser requests require Authorization header.",
        });
      }
    }

    // 2. Bearer token authentication on /mcp
    const configuredToken = (config.authToken || "").trim();
    if (path === "/mcp") {
      if (!isLoopbackHost && config.requireAuthForRemote !== false && !configuredToken) {
        return jsonResponse(401, "Unauthorized", {
          error:
            "Remote access requires a Bearer token. Generate or set a token in Zotero Preferences → ZotWeave (or disable 'Require Bearer token for remote requests').",
        });
      }
      if (configuredToken.length > 0) {
        const expected = `Bearer ${configuredToken}`;
        const provided = headers["authorization"] || "";
        if (provided !== expected) {
          return jsonResponse(401, "Unauthorized", {
            error: "Unauthorized: valid Bearer token required in Authorization header.",
          });
        }
      }
    }

    // 3. Health & diagnostics endpoint
    if (path === "/health" || path === "/") {
      if (method !== "GET" && method !== "HEAD") {
        return jsonResponse(405, "Method Not Allowed", { error: "Use GET /health" }, { Allow: "GET, HEAD" });
      }
      const health = await this.opts.getHealth();
      return jsonResponse(200, "OK", {
        ok: true,
        service: "zotweave",
        pluginVersion: this.opts.pluginVersion,
        endpoint: "/mcp",
        transport: "streamable-http",
        supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
        activeSessions: this.getSessionCount(),
        allowRemote: Boolean(config.allowRemote),
        contentPreset: config.contentPreset || "standard",
        semanticEnabled: Boolean(config.semantic?.enabled),
        mode: config.mode,
        allowTrash: config.allowTrash,
        authRequired: Boolean(configuredToken.length > 0 || (config.allowRemote && config.requireAuthForRemote !== false)),
        ...health,
      });
    }

    // 5. MCP Streamable HTTP endpoint (/mcp)
    if (path === "/mcp") {
      if (method === "GET") {
        // Strict MCP 2025-03-26 Streamable HTTP: 405 when server does not open an SSE stream on GET.
        return jsonResponse(
          405,
          "Method Not Allowed",
          {
            error: "This MCP server uses POST JSON-RPC over Streamable HTTP and does not open unsolicited SSE streams on GET.",
          },
          { Allow: "POST, DELETE" }
        );
      }

      if (method === "DELETE") {
        const sid = headers["mcp-session-id"];
        if (sid) {
          this.sessions.delete(sid);
        }
        return {
          status: 204,
          statusText: "No Content",
          headers: { "Cache-Control": "no-store" },
          body: "",
        };
      }

      if (method === "OPTIONS") {
        return {
          status: 204,
          statusText: "No Content",
          headers: {
            Allow: "POST, DELETE, OPTIONS",
            "Cache-Control": "no-store",
          },
          body: "",
        };
      }

      if (method !== "POST") {
        return jsonResponse(405, "Method Not Allowed", { error: `Unsupported method: ${method}` }, { Allow: "POST, DELETE" });
      }

      return this.handleMcpPost(req.body, headers);
    }

    return jsonResponse(404, "Not Found", {
      error: `Unknown endpoint '${path}'. Use POST /mcp or GET /health.`,
    });
  }

  private async handleMcpPost(
    rawBody: string,
    headers: Record<string, string>
  ): Promise<HttpResponseData> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody || "");
    } catch {
      return jsonResponse(400, "Bad Request", rpcError(null, -32700, "Parse error: invalid JSON payload"));
    }

    // Handle JSON-RPC batch or single message
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) {
        return jsonResponse(400, "Bad Request", rpcError(null, -32600, "Invalid Request: empty batch"));
      }
      const responses: Record<string, unknown>[] = [];
      let sessionId = headers["mcp-session-id"] || "";
      for (const item of parsed) {
        const out = await this.dispatchMessage(item as JsonRpcRequest, sessionId);
        if (out.sessionId) sessionId = out.sessionId;
        if (out.response) responses.push(out.response);
      }
      const extraHeaders: Record<string, string> = sessionId ? { "Mcp-Session-Id": sessionId } : {};
      if (responses.length === 0) {
        return { status: 202, statusText: "Accepted", headers: extraHeaders, body: "" };
      }
      return jsonResponse(200, "OK", responses, extraHeaders);
    }

    const out = await this.dispatchMessage(parsed as JsonRpcRequest, headers["mcp-session-id"] || "");
    const extraHeaders: Record<string, string> = out.sessionId ? { "Mcp-Session-Id": out.sessionId } : {};

    // Notifications (no id) MUST return 202 Accepted with empty body per MCP Streamable HTTP spec.
    if (!out.response) {
      return {
        status: 202,
        statusText: "Accepted",
        headers: extraHeaders,
        body: "",
      };
    }

    return jsonResponse(200, "OK", out.response, extraHeaders);
  }

  private async dispatchMessage(
    msg: JsonRpcRequest,
    incomingSessionId: string
  ): Promise<{ response: Record<string, unknown> | null; sessionId: string }> {
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return {
        response: rpcError(msg?.id, -32600, "Invalid Request: expected JSON-RPC 2.0 object with method"),
        sessionId: incomingSessionId,
      };
    }

    const isNotification = msg.id === undefined;
    let sessionId = incomingSessionId;

    if (sessionId && this.sessions.has(sessionId)) {
      this.sessions.get(sessionId)!.lastSeenAt = Date.now();
    }

    if (msg.method === "initialize") {
      const params = (msg.params || {}) as Record<string, unknown>;
      const requestedVersion = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const negotiated = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requestedVersion)
        ? requestedVersion
        : DEFAULT_PROTOCOL_VERSION;

      sessionId = makeSessionId();
      this.sessions.set(sessionId, {
        id: sessionId,
        createdAt: Date.now(),
        lastSeenAt: Date.now(),
        protocolVersion: negotiated,
        clientInfo: (params.clientInfo as Record<string, unknown>) || undefined,
      });
      this.pruneSessions();

      return {
        sessionId,
        response: {
          jsonrpc: "2.0",
          id: msg.id ?? null,
          result: {
            protocolVersion: negotiated,
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: {
              name: "zotweave",
              version: this.opts.pluginVersion,
            },
            instructions:
              "ZotWeave connects you directly to the user's local Zotero library. Prefer zotweave_search / zotweave_search_fulltext first, read PDFs in pages via zotweave_read_content, use zotweave_add_by_identifier for DOI/arXiv/PMID/ISBN imports, and confirm with the user before trashing items or bulk-modifying metadata.",
          },
        },
      };
    }

    if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") {
      return { response: null, sessionId };
    }

    if (msg.method === "ping") {
      return {
        sessionId,
        response: isNotification ? null : { jsonrpc: "2.0", id: msg.id ?? null, result: {} },
      };
    }

    if (msg.method === "tools/list") {
      const tools = this.opts.getTools().map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: t.annotations,
      }));
      return {
        sessionId,
        response: isNotification ? null : { jsonrpc: "2.0", id: msg.id ?? null, result: { tools } },
      };
    }

    if (msg.method === "tools/call") {
      const params = (msg.params || {}) as Record<string, unknown>;
      const name = typeof params.name === "string" ? params.name : "";
      const args = (params.arguments && typeof params.arguments === "object"
        ? params.arguments
        : {}) as Record<string, unknown>;

      const tool = this.opts.getTools().find((t) => t.name === name);
      if (!tool) {
        return {
          sessionId,
          response: rpcError(msg.id, -32602, `Unknown tool: '${name}'`),
        };
      }

      const config = this.opts.getConfig();

      // Permission guards enforced centrally at the Zotero server boundary
      if (config.mode === "readonly" && (tool.category === "write" || tool.category === "trash")) {
        return {
          sessionId,
          response: {
            jsonrpc: "2.0",
            id: msg.id ?? null,
            result: {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `ZotWeave is currently in read-only mode. Enable Read-Write mode in Zotero Preferences → ZotWeave to call '${tool.name}'.`,
                },
              ],
            },
          },
        };
      }

      if (tool.category === "trash" && !config.allowTrash) {
        return {
          sessionId,
          response: {
            jsonrpc: "2.0",
            id: msg.id ?? null,
            result: {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Trashing items is disabled by default for safety. Enable 'Allow moving items to Trash' in Zotero Preferences → ZotWeave to call '${tool.name}'.`,
                },
              ],
            },
          },
        };
      }

      try {
        const data = await tool.handler(args, {
          config,
          limits: resolveContentLimits(config),
          pluginVersion: this.opts.pluginVersion,
        });
        // Compact JSON saves ~25-30% bytes and LLM input tokens on every tool response.
        const text = typeof data === "string" ? data : JSON.stringify(data);
        return {
          sessionId,
          response: isNotification
            ? null
            : {
                jsonrpc: "2.0",
                id: msg.id ?? null,
                result: {
                  content: [{ type: "text", text }],
                  isError: false,
                },
              },
        };
      } catch (err: any) {
        const message = err?.message ? String(err.message) : String(err);
        return {
          sessionId,
          response: isNotification
            ? null
            : {
                jsonrpc: "2.0",
                id: msg.id ?? null,
                result: {
                  content: [{ type: "text", text: `Error in ${tool.name}: ${message}` }],
                  isError: true,
                },
              },
        };
      }
    }

    if (msg.method === "resources/list") {
      return {
        sessionId,
        response: isNotification ? null : { jsonrpc: "2.0", id: msg.id ?? null, result: { resources: [] } },
      };
    }

    if (msg.method === "prompts/list") {
      return {
        sessionId,
        response: isNotification ? null : { jsonrpc: "2.0", id: msg.id ?? null, result: { prompts: [] } },
      };
    }

    if (isNotification) {
      return { response: null, sessionId };
    }

    return {
      sessionId,
      response: rpcError(msg.id, -32601, `Method not found: '${msg.method}'`),
    };
  }
}
