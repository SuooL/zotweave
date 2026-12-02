import type { HttpRequestData } from "../types";
import type { McpHttpHandler } from "./mcp-handler";

declare const ChromeUtils: any;
declare const Components: any;
declare const Cc: any;
declare const Ci: any;
declare const Zotero: any;

function loadHttpServerClass(): any {
  const candidates = [
    () => ChromeUtils.importESModule("chrome://remote/content/server/httpd.sys.mjs").HttpServer,
    () => ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs").HttpServer,
    () => ChromeUtils.import("resource://testing-common/httpd.js").HttpServer,
  ];
  for (const loader of candidates) {
    try {
      const cls = loader();
      if (cls) return cls;
    } catch {
      // Try next candidate
    }
  }
  throw new Error("ZotWeave: Could not load Mozilla HttpServer module in this Zotero runtime.");
}

function readRequestBody(request: any, contentLength: number): string {
  if (!contentLength || contentLength <= 0) return "";
  try {
    if (typeof Zotero !== "undefined" && Zotero.Server?.networkStreamToString) {
      return Zotero.Server.networkStreamToString(request.bodyInputStream, contentLength);
    }
  } catch {
    // Fall back to NetUtil
  }

  const { NetUtil } = ChromeUtils.importESModule("resource://gre/modules/NetUtil.sys.mjs");
  const raw = NetUtil.readInputStreamToString(request.bodyInputStream, contentLength, {
    charset: "UTF-8",
  });
  return raw;
}

function writeUtf8Body(response: any, body: string): void {
  if (!body) return;
  const cc = typeof Cc !== "undefined" ? Cc : Components.classes;
  const ci = typeof Ci !== "undefined" ? Ci : Components.interfaces;
  const converter = cc["@mozilla.org/intl/converter-output-stream;1"].createInstance(
    ci.nsIConverterOutputStream
  );
  converter.init(response.bodyOutputStream, "UTF-8", 4096, "?".charCodeAt(0));
  converter.writeString(body);
  converter.flush();
}

export class ZotWeaveHttpServer {
  private server: any = null;
  private currentPort: number | null = null;
  private currentAllowRemote = false;
  private handler: McpHttpHandler;
  private lastError: string | null = null;

  constructor(handler: McpHttpHandler) {
    this.handler = handler;
  }

  public isRunning(): boolean {
    return this.server !== null;
  }

  public getPort(): number | null {
    return this.currentPort;
  }

  public isRemoteBound(): boolean {
    return this.currentAllowRemote;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public start(port: number, allowRemote = false): void {
    this.stop();
    this.lastError = null;
    const safePort = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 23121;
    const HttpServer = loadHttpServerClass();
    const srv = new HttpServer();

    srv.registerPrefixHandler("/", (request: any, response: any) => {
      response.processAsync();
      this.handleAsync(request, response).catch((err: any) => {
        try {
          const errBody = JSON.stringify({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32603,
              message: `Internal ZotWeave server error: ${err?.message || String(err)}`,
            },
          });
          const byteLen = new TextEncoder().encode(errBody).byteLength;
          response.setStatusLine("1.1", 500, "Internal Server Error");
          response.setHeader("Content-Type", "application/json; charset=utf-8", false);
          response.setHeader("Content-Length", String(byteLen), false);
          writeUtf8Body(response, errBody);
        } catch {
          // Ignore secondary write failure
        } finally {
          try {
            response.finish();
          } catch {
            // Ignore
          }
        }
      });
    });

    try {
      if (allowRemote && typeof srv._start === "function") {
        // Bind 0.0.0.0 so LAN / remote SSH / container agents can reach Zotero.
        srv._start(safePort, "0.0.0.0");
        this.currentAllowRemote = true;
      } else {
        // Default: bind strictly to loopback (127.0.0.1 / localhost).
        srv.start(safePort);
        this.currentAllowRemote = false;
      }
      this.server = srv;
      this.currentPort = safePort;
      if (typeof Zotero !== "undefined" && Zotero.debug) {
        const bindHost = this.currentAllowRemote ? "0.0.0.0" : "127.0.0.1";
        Zotero.debug(`[ZotWeave] Streamable HTTP MCP server listening on http://${bindHost}:${safePort}/mcp`);
      }
    } catch (err: any) {
      this.lastError = err?.message || String(err);
      this.server = null;
      this.currentPort = null;
      this.currentAllowRemote = false;
      throw err;
    }
  }

  private async handleAsync(request: any, response: any): Promise<void> {
    const headers: Record<string, string> = {};
    try {
      for (const { data: name } of request.headers) {
        headers[String(name).toLowerCase()] = String(request.getHeader(name));
      }
    } catch {
      // Fallback for older enumerator APIs
      const enumerator = request.headers;
      while (enumerator?.hasMoreElements?.()) {
        const h = enumerator.getNext();
        const name = String(h?.data || h);
        headers[name.toLowerCase()] = String(request.getHeader(name));
      }
    }

    const contentLength = parseInt(headers["content-length"] || "0", 10) || 0;
    const body = contentLength > 0 ? readRequestBody(request, contentLength) : "";

    const reqData: HttpRequestData = {
      method: String(request.method || "GET"),
      path: String(request.path || "/"),
      queryString: String(request.queryString || ""),
      headers,
      body,
    };

    const resData = await this.handler.handleHttp(reqData);
    const bodyStr = resData.body || "";
    const byteLen = new TextEncoder().encode(bodyStr).byteLength;

    response.setStatusLine("1.1", resData.status, resData.statusText);
    for (const [k, v] of Object.entries(resData.headers || {})) {
      response.setHeader(k, v, false);
    }
    response.setHeader("Content-Length", String(byteLen), false);
    if (byteLen > 0) {
      writeUtf8Body(response, bodyStr);
    }
    response.finish();
  }

  public stop(): void {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.currentPort = null;
    try {
      srv.stop(() => {});
    } catch {
      try {
        srv.stop();
      } catch {
        // Ignore shutdown errors
      }
    }
  }
}
