import { ZotWeaveHttpServer } from "./server/http-server";
import { McpHttpHandler } from "./server/mcp-handler";
import { createAllTools } from "./tools/registry";
import type { ToolDefinition, ZotWeaveConfig, ZotWeaveMode } from "./types";

declare const Zotero: any;
declare const Services: any;

const PREF_PREFIX = "extensions.zotweave.";

function readPref<T>(key: string, fallback: T): T {
  try {
    const val = Zotero.Prefs.get(PREF_PREFIX + key, true);
    return val === undefined || val === null ? fallback : (val as T);
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: boolean | number | string): void {
  Zotero.Prefs.set(PREF_PREFIX + key, value, true);
}

export class ZotWeaveAddon {
  public id = "zotweave@suool.dev";
  public version = "0.1.0";
  public rootURI = "";

  private tools: ToolDefinition[] = [];
  private mcpHandler: McpHttpHandler | null = null;
  private httpServer: ZotWeaveHttpServer | null = null;
  private prefObserver: { observe: (...args: any[]) => void } | null = null;
  private prefPaneID: string | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  public getConfig(): ZotWeaveConfig {
    const modeRaw = String(readPref("mode", "readwrite"));
    const mode: ZotWeaveMode = modeRaw === "readonly" ? "readonly" : "readwrite";
    const port = Number(readPref("port", 23121)) || 23121;
    const maxContentChars = Number(readPref("maxContentChars", 24000)) || 24000;
    return {
      enabled: Boolean(readPref("enabled", true)),
      port: port >= 1024 && port <= 65535 ? port : 23121,
      mode,
      allowTrash: Boolean(readPref("allowTrash", false)),
      authToken: String(readPref("authToken", "")),
      maxContentChars,
      debug: Boolean(readPref("debug", false)),
    };
  }

  public updateConfig(partial: Partial<ZotWeaveConfig>): ZotWeaveConfig {
    if (partial.enabled !== undefined) writePref("enabled", Boolean(partial.enabled));
    if (partial.port !== undefined) writePref("port", Number(partial.port));
    if (partial.mode !== undefined) writePref("mode", partial.mode);
    if (partial.allowTrash !== undefined) writePref("allowTrash", Boolean(partial.allowTrash));
    if (partial.authToken !== undefined) writePref("authToken", String(partial.authToken));
    if (partial.maxContentChars !== undefined) writePref("maxContentChars", Number(partial.maxContentChars));
    if (partial.debug !== undefined) writePref("debug", Boolean(partial.debug));
    return this.getConfig();
  }

  public getStatus(): Record<string, unknown> {
    const cfg = this.getConfig();
    return {
      running: Boolean(this.httpServer?.isRunning()),
      port: this.httpServer?.getPort() ?? cfg.port,
      endpoint: `http://127.0.0.1:${this.httpServer?.getPort() ?? cfg.port}/mcp`,
      healthUrl: `http://127.0.0.1:${this.httpServer?.getPort() ?? cfg.port}/health`,
      lastError: this.httpServer?.getLastError() || null,
      activeSessions: this.mcpHandler?.getSessionCount() ?? 0,
      toolCount: this.tools.length,
      config: {
        ...cfg,
        authToken: cfg.authToken ? "***configured***" : "",
      },
      zoteroVersion: String(Zotero.version || "unknown"),
      betterBibTeX: Boolean(Zotero.BetterBibTeX),
    };
  }

  public async startup(opts: { id: string; version: string; rootURI: string }): Promise<void> {
    this.id = opts.id || this.id;
    this.version = opts.version || this.version;
    this.rootURI = opts.rootURI || "";

    await Zotero.initializationPromise;

    this.tools = createAllTools();
    this.mcpHandler = new McpHttpHandler({
      pluginVersion: this.version,
      getConfig: () => this.getConfig(),
      getTools: () => this.tools,
      getHealth: async () => {
        const libs = Zotero.Libraries.getAll?.() || [];
        let indexStats: unknown = null;
        try {
          if (Zotero.Fulltext?.getIndexStats) {
            indexStats = await Zotero.Fulltext.getIndexStats();
          }
        } catch {
          indexStats = null;
        }
        return {
          zoteroVersion: String(Zotero.version || "unknown"),
          port: this.httpServer?.getPort() ?? this.getConfig().port,
          librariesCount: libs.length,
          toolCount: this.tools.length,
          betterBibTeX: Boolean(Zotero.BetterBibTeX),
          indexStats,
        };
      },
    });
    this.httpServer = new ZotWeaveHttpServer(this.mcpHandler);

    // Register Zotero Preference Pane
    try {
      this.prefPaneID = await Zotero.PreferencePanes.register({
        pluginID: this.id,
        id: "zotweave-prefpane",
        label: "ZotWeave",
        src: this.rootURI + "content/preferences.xhtml",
        scripts: [this.rootURI + "content/preferences.js"],
        image: this.rootURI + "content/icon.svg",
      });
    } catch (err) {
      Zotero.logError(err);
    }

    // Watch preference changes for live reload
    this.prefObserver = {
      observe: (_subject: any, topic: string, data: string) => {
        if (topic !== "nsPref:changed") return;
        if (data === PREF_PREFIX + "enabled" || data === PREF_PREFIX + "port") {
          this.scheduleApplyServerState();
        }
      },
    };
    try {
      Services.prefs.addObserver(PREF_PREFIX, this.prefObserver, false);
    } catch (err) {
      Zotero.logError(err);
    }

    this.applyServerState();
  }

  private scheduleApplyServerState(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.applyServerState();
    }, 150);
  }

  public applyServerState(): void {
    if (!this.httpServer) return;
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      this.httpServer.stop();
      return;
    }
    try {
      this.httpServer.start(cfg.port);
    } catch (err) {
      Zotero.logError(err);
    }
  }

  public restartServer(): void {
    this.httpServer?.stop();
    this.applyServerState();
  }

  public onMainWindowLoad(_window: any): void {
    // Reserved for future quick-menu actions
  }

  public onMainWindowUnload(_window: any): void {
    // Reserved for future cleanup
  }

  public async shutdown(): Promise<void> {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.prefObserver) {
      try {
        Services.prefs.removeObserver(PREF_PREFIX, this.prefObserver);
      } catch {
        // Ignore
      }
      this.prefObserver = null;
    }
    if (this.prefPaneID && Zotero.PreferencePanes?.unregister) {
      try {
        Zotero.PreferencePanes.unregister(this.prefPaneID);
      } catch {
        // Ignore
      }
      this.prefPaneID = null;
    }
    this.httpServer?.stop();
    this.httpServer = null;
    this.mcpHandler = null;
  }
}

// Mount onto Zotero global when loaded via bootstrap.js
if (typeof Zotero !== "undefined") {
  Zotero.ZotWeave = new ZotWeaveAddon();
}
