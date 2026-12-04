import { SemanticService } from "./semantic/indexer";
import { ZotWeaveHttpServer } from "./server/http-server";
import { McpHttpHandler } from "./server/mcp-handler";
import { createAllTools } from "./tools/registry";
import type { ContentPreset, SemanticConfig, ToolDefinition, ZotWeaveConfig, ZotWeaveMode } from "./types";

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

const VALID_PRESETS = new Set<ContentPreset>(["minimal", "preview", "standard", "complete", "custom"]);

export class ZotWeaveAddon {
  public id = "zotweave@suool.dev";
  public version = "0.0.2";
  public rootURI = "";

  private tools: ToolDefinition[] = [];
  private mcpHandler: McpHttpHandler | null = null;
  private httpServer: ZotWeaveHttpServer | null = null;
  private semanticService: SemanticService | null = null;
  private prefObserver: { observe: (...args: any[]) => void } | null = null;
  private prefPaneID: string | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  public getConfig(): ZotWeaveConfig {
    const modeRaw = String(readPref("mode", "readwrite"));
    const mode: ZotWeaveMode = modeRaw === "readonly" ? "readonly" : "readwrite";
    const presetRaw = String(readPref("contentPreset", "standard")) as ContentPreset;
    const contentPreset: ContentPreset = VALID_PRESETS.has(presetRaw) ? presetRaw : "standard";
    const port = Number(readPref("port", 23121)) || 23121;
    const costRaw = parseFloat(String(readPref("costPerMillionTokens", "0")));

    return {
      enabled: Boolean(readPref("enabled", true)),
      port: port >= 1024 && port <= 65535 ? port : 23121,
      allowRemote: Boolean(readPref("allowRemote", false)),
      requireAuthForRemote: Boolean(readPref("requireAuthForRemote", true)),
      mode,
      allowTrash: Boolean(readPref("allowTrash", false)),
      authToken: String(readPref("authToken", "")),
      debug: Boolean(readPref("debug", false)),
      contentPreset,
      maxContentChars: Number(readPref("maxContentChars", 12000)) || 12000,
      defaultSearchLimit: Number(readPref("defaultSearchLimit", 15)) || 15,
      maxAttachments: Number(readPref("maxAttachments", 10)) || 10,
      maxNotes: Number(readPref("maxNotes", 10)) || 10,
      maxAnnotations: Number(readPref("maxAnnotations", 50)) || 50,
      includeWebpageSnapshots: Boolean(readPref("includeWebpageSnapshots", false)),
      includeMetadata: Boolean(readPref("includeMetadata", true)),
      compressWhitespace: Boolean(readPref("compressWhitespace", true)),
      semantic: {
        enabled: Boolean(readPref("semanticEnabled", false)),
        baseUrl: String(readPref("embeddingBaseUrl", "http://127.0.0.1:11434/v1")),
        apiKey: String(readPref("embeddingApiKey", "")),
        model: String(readPref("embeddingModel", "bge-m3")),
        dimensions: Number(readPref("embeddingDimensions", 0)) || 0,
        timeoutSec: Math.max(5, Math.min(Number(readPref("embeddingTimeoutSec", 30)) || 30, 600)),
        batchSize: Math.max(1, Math.min(Number(readPref("embeddingBatchSize", 16)) || 16, 64)),
        rateLimitRpm: Math.max(0, Number(readPref("rateLimitRpm", 0)) || 0),
        rateLimitTpm: Math.max(0, Number(readPref("rateLimitTpm", 0)) || 0),
        costPerMillionTokens: Number.isFinite(costRaw) && costRaw >= 0 ? costRaw : 0,
        autoUpdateIndex: Boolean(readPref("autoUpdateIndex", true)),
        chunkChars: Math.max(200, Math.min(Number(readPref("indexChunkChars", 1200)) || 1200, 3000)),
        chunkOverlap: Math.max(0, Math.min(Number(readPref("indexChunkOverlap", 150)) || 150, 500)),
        maxChunksPerItem: Math.max(1, Math.min(Number(readPref("indexMaxChunksPerItem", 50)) || 50, 200)),
        indexDbPath: String(readPref("indexDbPath", "")),
        hybridSearchDefault: Boolean(readPref("hybridSearchDefault", true)),
      },
    };
  }

  public updateConfig(
    partial: Partial<Omit<ZotWeaveConfig, "semantic">> & {
      semantic?: Partial<ZotWeaveConfig["semantic"]>;
    }
  ): ZotWeaveConfig {
    if (partial.enabled !== undefined) writePref("enabled", Boolean(partial.enabled));
    if (partial.port !== undefined) writePref("port", Number(partial.port));
    if (partial.allowRemote !== undefined) writePref("allowRemote", Boolean(partial.allowRemote));
    if (partial.requireAuthForRemote !== undefined) writePref("requireAuthForRemote", Boolean(partial.requireAuthForRemote));
    if (partial.mode !== undefined) writePref("mode", partial.mode);
    if (partial.allowTrash !== undefined) writePref("allowTrash", Boolean(partial.allowTrash));
    if (partial.authToken !== undefined) writePref("authToken", String(partial.authToken));
    if (partial.debug !== undefined) writePref("debug", Boolean(partial.debug));

    if (partial.contentPreset !== undefined) writePref("contentPreset", partial.contentPreset);
    if (partial.maxContentChars !== undefined) writePref("maxContentChars", Number(partial.maxContentChars));
    if (partial.defaultSearchLimit !== undefined) writePref("defaultSearchLimit", Number(partial.defaultSearchLimit));
    if (partial.maxAttachments !== undefined) writePref("maxAttachments", Number(partial.maxAttachments));
    if (partial.maxNotes !== undefined) writePref("maxNotes", Number(partial.maxNotes));
    if (partial.maxAnnotations !== undefined) writePref("maxAnnotations", Number(partial.maxAnnotations));
    if (partial.includeWebpageSnapshots !== undefined) writePref("includeWebpageSnapshots", Boolean(partial.includeWebpageSnapshots));
    if (partial.includeMetadata !== undefined) writePref("includeMetadata", Boolean(partial.includeMetadata));
    if (partial.compressWhitespace !== undefined) writePref("compressWhitespace", Boolean(partial.compressWhitespace));

    if (partial.semantic) {
      const s = partial.semantic;
      if (s.enabled !== undefined) writePref("semanticEnabled", Boolean(s.enabled));
      if (s.baseUrl !== undefined) writePref("embeddingBaseUrl", String(s.baseUrl));
      if (s.apiKey !== undefined) writePref("embeddingApiKey", String(s.apiKey));
      if (s.model !== undefined) writePref("embeddingModel", String(s.model));
      if (s.dimensions !== undefined) writePref("embeddingDimensions", Number(s.dimensions));
      if (s.timeoutSec !== undefined) writePref("embeddingTimeoutSec", Number(s.timeoutSec));
      if (s.batchSize !== undefined) writePref("embeddingBatchSize", Number(s.batchSize));
      if (s.rateLimitRpm !== undefined) writePref("rateLimitRpm", Number(s.rateLimitRpm));
      if (s.rateLimitTpm !== undefined) writePref("rateLimitTpm", Number(s.rateLimitTpm));
      if (s.costPerMillionTokens !== undefined) writePref("costPerMillionTokens", String(s.costPerMillionTokens));
      if (s.autoUpdateIndex !== undefined) writePref("autoUpdateIndex", Boolean(s.autoUpdateIndex));
      if (s.chunkChars !== undefined) writePref("indexChunkChars", Number(s.chunkChars));
      if (s.chunkOverlap !== undefined) writePref("indexChunkOverlap", Number(s.chunkOverlap));
      if (s.maxChunksPerItem !== undefined) writePref("indexMaxChunksPerItem", Number(s.maxChunksPerItem));
      if (s.indexDbPath !== undefined) writePref("indexDbPath", String(s.indexDbPath));
      if (s.hybridSearchDefault !== undefined) writePref("hybridSearchDefault", Boolean(s.hybridSearchDefault));
    }

    return this.getConfig();
  }

  public getStatus(): Record<string, unknown> {
    const cfg = this.getConfig();
    const bindHost = this.httpServer?.isRemoteBound() ? "0.0.0.0" : "127.0.0.1";
    const port = this.httpServer?.getPort() ?? cfg.port;
    return {
      running: Boolean(this.httpServer?.isRunning()),
      bindHost,
      port,
      allowRemote: Boolean(this.httpServer?.isRemoteBound()),
      endpoint: `http://127.0.0.1:${port}/mcp`,
      healthUrl: `http://127.0.0.1:${port}/health`,
      lastError: this.httpServer?.getLastError() || null,
      activeSessions: this.mcpHandler?.getSessionCount() ?? 0,
      toolCount: this.tools.length,
      config: {
        ...cfg,
        authToken: cfg.authToken ? "***configured***" : "",
        semantic: {
          ...cfg.semantic,
          apiKey: cfg.semantic.apiKey ? "***configured***" : "",
        },
      },
      zoteroVersion: String(Zotero.version || "unknown"),
      betterBibTeX: Boolean(Zotero.BetterBibTeX),
    };
  }

  public async getSemanticStatus(): Promise<Record<string, unknown>> {
    if (!this.semanticService) {
      return { enabled: this.getConfig().semantic.enabled, initialized: false };
    }
    return this.semanticService.getFullStatus();
  }

  public async testEmbeddingConnection(override?: Partial<SemanticConfig>): Promise<unknown> {
    if (!this.semanticService) {
      throw new Error("Semantic service is not initialized");
    }
    return this.semanticService.testConnection(override);
  }

  public startIndexJob(mode: "build" | "rebuild" | "retry_failed"): unknown {
    if (!this.semanticService) throw new Error("Semantic service is not initialized");
    return this.semanticService.startIndexJob(mode);
  }

  public pauseIndex(): unknown {
    return this.semanticService?.pause();
  }

  public resumeIndex(): unknown {
    return this.semanticService?.resume();
  }

  public abortIndex(): unknown {
    return this.semanticService?.abort();
  }

  public async clearIndex(): Promise<void> {
    await this.semanticService?.clearIndex();
  }

  public resetApiUsage(): unknown {
    return this.semanticService?.resetUsageStats();
  }

  public async startup(opts: { id: string; version: string; rootURI: string }): Promise<void> {
    this.id = opts.id || this.id;
    this.version = opts.version || this.version;
    this.rootURI = opts.rootURI || "";

    await Zotero.initializationPromise;

    this.semanticService = new SemanticService(() => this.getConfig().semantic);
    try {
      await this.semanticService.init();
    } catch (err) {
      Zotero.logError(err);
    }

    this.tools = createAllTools(() => this.semanticService);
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
          bindHost: this.httpServer?.isRemoteBound() ? "0.0.0.0" : "127.0.0.1",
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

    // Watch server lifecycle preference changes for live reload
    this.prefObserver = {
      observe: (_subject: any, topic: string, data: string) => {
        if (topic !== "nsPref:changed") return;
        if (
          data === PREF_PREFIX + "enabled" ||
          data === PREF_PREFIX + "port" ||
          data === PREF_PREFIX + "allowRemote"
        ) {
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
      this.httpServer.start(cfg.port, cfg.allowRemote);
    } catch (err) {
      Zotero.logError(err);
    }
  }

  public restartServer(): void {
    this.httpServer?.stop();
    this.applyServerState();
  }

  public onMainWindowLoad(_window: any): void {}

  public onMainWindowUnload(_window: any): void {}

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
    if (this.semanticService) {
      await this.semanticService.shutdown();
      this.semanticService = null;
    }
  }
}

if (typeof Zotero !== "undefined") {
  Zotero.ZotWeave = new ZotWeaveAddon();
}
