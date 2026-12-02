import type { SemanticConfig } from "../types.ts";
import { getItemCreators, getItemTags, safeGetField } from "../utils/formatters.ts";
import { htmlToPlainText } from "../utils/markdown.ts";
import { EmbeddingClient, type ApiUsageStats, type ConnectionTestResult } from "./embedding-client.ts";
import { chunkText, detectLang, fastHash, l2Normalize } from "./math.ts";
import { VectorStore, type VectorSearchHit, type VectorStoreStats } from "./vector-store.ts";

declare const Zotero: any;

export type IndexTaskState = "idle" | "indexing" | "paused" | "completed" | "error";

export interface IndexProgress {
  state: IndexTaskState;
  total: number;
  processed: number;
  succeeded: number;
  skipped: number;
  failed: number;
  currentItemTitle: string;
  startedAt: number | null;
  etaSeconds: number | null;
  lastError: string | null;
}

async function extractIndexableText(item: any): Promise<{ text: string; hash: string }> {
  const title = safeGetField(item, "title");
  const creators = getItemCreators(item).join(", ");
  const date = safeGetField(item, "date");
  const pub = safeGetField(item, "publicationTitle") || safeGetField(item, "proceedingsTitle");
  const abstract = safeGetField(item, "abstractNote");
  const tags = getItemTags(item).join(", ");

  const headerParts = [
    title ? `Title: ${title}` : "",
    creators ? `Authors: ${creators}` : "",
    date ? `Date: ${date}` : "",
    pub ? `Venue: ${pub}` : "",
    tags ? `Tags: ${tags}` : "",
    abstract ? `Abstract: ${abstract}` : "",
  ].filter(Boolean);

  let bodyText = "";
  let attSig = "";

  if (item.isRegularItem?.()) {
    // 1. Pull cached PDF full text if available (fast, zero PDFWorker spawn during bulk indexing)
    try {
      const attIds: number[] = item.getAttachments?.() || [];
      const atts: any[] = attIds.length ? (await Zotero.Items.getAsync(attIds)) || [] : [];
      const pdfAtt = atts.find(
        (a) =>
          a &&
          !a.deleted &&
          (a.attachmentContentType === "application/pdf" ||
            /\.pdf$/i.test(String(a.attachmentFilename || "")))
      );
      if (pdfAtt) {
        attSig = `${pdfAtt.key}:${pdfAtt.dateModified || ""}`;
        const cacheFile = Zotero.Fulltext?.getItemCacheFile?.(pdfAtt);
        if (cacheFile && (await cacheFile.exists?.())) {
          bodyText = String((await Zotero.File.getContentsAsync(cacheFile)) || "");
        }
      }
    } catch {
      // Ignore attachment extraction errors
    }

    // 2. Append short child note summaries
    try {
      const noteIds: number[] = item.getNotes?.() || [];
      if (noteIds.length > 0) {
        const notes: any[] = (await Zotero.Items.getAsync(noteIds.slice(0, 5))) || [];
        const noteText = notes
          .filter((n) => n && !n.deleted)
          .map((n) => htmlToPlainText(n.getNote?.() || "").slice(0, 1200))
          .filter(Boolean)
          .join("\n");
        if (noteText) {
          bodyText = `${bodyText}\n\nNotes:\n${noteText}`;
        }
      }
    } catch {
      // Ignore
    }
  }

  const combined = `${headerParts.join("\n")}\n\n${bodyText}`.trim();
  const hash = fastHash(`${item.key}|${item.dateModified || ""}|${attSig}|${combined.length}`);
  return { text: combined, hash };
}

export class SemanticService {
  private getConfig: () => SemanticConfig;
  private store = new VectorStore();
  private client: EmbeddingClient;
  private notifierID: string | null = null;
  private pendingAutoKeys = new Map<string, number>(); // itemKey -> libraryID
  private autoTimer: ReturnType<typeof setTimeout> | null = null;

  private pauseRequested = false;
  private abortRequested = false;
  private pauseWaiters: Array<() => void> = [];
  private activeJob: Promise<void> | null = null;

  private progress: IndexProgress = {
    state: "idle",
    total: 0,
    processed: 0,
    succeeded: 0,
    skipped: 0,
    failed: 0,
    currentItemTitle: "",
    startedAt: null,
    etaSeconds: null,
    lastError: null,
  };

  constructor(getConfig: () => SemanticConfig) {
    this.getConfig = getConfig;
    this.client = new EmbeddingClient(getConfig, undefined, (usage) => {
      this.store.setMeta("api_usage_json", JSON.stringify(usage)).catch(() => {});
    });
  }

  public async init(): Promise<void> {
    const cfg = this.getConfig();
    await this.store.open(cfg.indexDbPath);
    const savedUsageRaw = await this.store.getMeta("api_usage_json");
    if (savedUsageRaw) {
      try {
        const parsed = JSON.parse(savedUsageRaw);
        this.client = new EmbeddingClient(this.getConfig, parsed, (usage) => {
          this.store.setMeta("api_usage_json", JSON.stringify(usage)).catch(() => {});
        });
      } catch {
        // Ignore malformed saved usage
      }
    }
    this.registerNotifier();
  }

  public async shutdown(): Promise<void> {
    this.abort();
    if (this.autoTimer) {
      clearTimeout(this.autoTimer);
      this.autoTimer = null;
    }
    if (this.notifierID && typeof Zotero !== "undefined" && Zotero.Notifier?.unregisterObserver) {
      try {
        Zotero.Notifier.unregisterObserver(this.notifierID);
      } catch {
        // Ignore
      }
      this.notifierID = null;
    }
    await this.store.close();
  }

  private registerNotifier(): void {
    if (this.notifierID || typeof Zotero === "undefined" || !Zotero.Notifier?.registerObserver) return;
    this.notifierID = Zotero.Notifier.registerObserver(
      {
        notify: async (event: string, type: string, ids: number[]) => {
          if (type !== "item") return;
          const cfg = this.getConfig();
          if (!cfg.enabled || !cfg.autoUpdateIndex) return;
          if (!["add", "modify", "trash", "delete"].includes(event)) return;

          if (event === "trash" || event === "delete") {
            const items = (await Zotero.Items.getAsync(ids)) || [];
            for (const it of items) {
              if (it?.key) {
                this.store.deleteItem(String(it.key)).catch(() => {});
              }
            }
            return;
          }

          const items = (await Zotero.Items.getAsync(ids)) || [];
          for (const it of items) {
            if (!it || it.deleted) continue;
            const target = it.parentItemID ? await Zotero.Items.getAsync(it.parentItemID) : it;
            if (target?.isRegularItem?.() && !target.deleted) {
              this.pendingAutoKeys.set(String(target.key), Number(target.libraryID));
            }
          }
          if (this.pendingAutoKeys.size > 0) {
            if (this.autoTimer) clearTimeout(this.autoTimer);
            this.autoTimer = setTimeout(() => {
              this.autoTimer = null;
              this.flushAutoUpdates().catch(() => {});
            }, 3000);
          }
        },
      },
      ["item"],
      "zotweave-semantic"
    );
  }

  private async flushAutoUpdates(): Promise<void> {
    if (this.activeJob || this.pendingAutoKeys.size === 0) return;
    const cfg = this.getConfig();
    if (!cfg.enabled || !cfg.autoUpdateIndex) {
      this.pendingAutoKeys.clear();
      return;
    }
    const batch = Array.from(this.pendingAutoKeys.entries());
    this.pendingAutoKeys.clear();
    await this.store.open(cfg.indexDbPath);
    for (const [itemKey, libraryID] of batch) {
      try {
        await this.indexSingleItem(itemKey, libraryID);
      } catch {
        // Recorded in item_state as failed
      }
    }
  }

  public getProgress(): IndexProgress {
    return { ...this.progress };
  }

  public getUsageStats(): ApiUsageStats {
    return this.client.getUsageStats();
  }

  public resetUsageStats(): ApiUsageStats {
    return this.client.resetUsageStats();
  }

  public async testConnection(override?: Partial<SemanticConfig>): Promise<ConnectionTestResult> {
    return this.client.testConnection(override);
  }

  public async getFullStatus(): Promise<Record<string, unknown>> {
    const cfg = this.getConfig();
    await this.store.open(cfg.indexDbPath);
    const stats: VectorStoreStats = await this.store.getStats();
    const dimensionMismatch =
      Boolean(stats.storedDimensions && cfg.dimensions > 0 && stats.storedDimensions !== cfg.dimensions);
    const modelMismatch =
      Boolean(stats.storedModel && cfg.model && stats.storedModel !== cfg.model.trim());

    return {
      enabled: cfg.enabled,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      configuredDimensions: cfg.dimensions || "auto",
      autoUpdateIndex: cfg.autoUpdateIndex,
      hybridSearchDefault: cfg.hybridSearchDefault,
      dimensionMismatch,
      modelMismatch,
      index: {
        ...stats,
        dbSizeMB: Number((stats.dbSizeBytes / (1024 * 1024)).toFixed(2)),
      },
      progress: this.getProgress(),
      apiUsage: this.getUsageStats(),
    };
  }

  public async semanticSearch(params: {
    query: string;
    libraryID?: number;
    allowedItemKeys?: Set<string> | null;
    minScore?: number;
    limit?: number;
  }): Promise<{ hits: VectorSearchHit[]; queryDimensions: number }> {
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      throw new Error("Semantic search is disabled. Enable it in Zotero Preferences → ZotWeave → Semantic.");
    }
    await this.store.open(cfg.indexDbPath);
    const embedRes = await this.client.embedTexts([params.query]);
    const unitQuery = l2Normalize(embedRes.vectors[0]);
    const hits = await this.store.searchByVector(unitQuery, {
      libraryID: params.libraryID,
      allowedItemKeys: params.allowedItemKeys,
      minScore: params.minScore ?? 0.25,
      limit: params.limit ?? 15,
    });
    return { hits, queryDimensions: embedRes.dimensions };
  }

  public async findSimilar(params: {
    itemKey: string;
    libraryID?: number;
    minScore?: number;
    limit?: number;
  }): Promise<VectorSearchHit[]> {
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      throw new Error("Semantic search is disabled. Enable it in Zotero Preferences → ZotWeave → Semantic.");
    }
    await this.store.open(cfg.indexDbPath);
    let meanVec = await this.store.getItemMeanVector(params.itemKey);
    if (!meanVec) {
      // Auto-index the seed item on the fly so find_similar works even before full indexing.
      await this.indexSingleItem(params.itemKey, params.libraryID);
      meanVec = await this.store.getItemMeanVector(params.itemKey);
    }
    if (!meanVec) {
      throw new Error(`No indexable text available for item '${params.itemKey}'`);
    }
    return this.store.searchByVector(meanVec, {
      libraryID: params.libraryID,
      excludeItemKey: params.itemKey,
      minScore: params.minScore ?? 0.3,
      limit: params.limit ?? 10,
    });
  }

  public async indexSingleItem(itemKey: string, libraryID?: number): Promise<{ chunkCount: number; skipped: boolean }> {
    const cfg = this.getConfig();
    await this.store.open(cfg.indexDbPath);
    const libID = libraryID || Zotero.Libraries.userLibraryID;
    const item = await Zotero.Items.getByLibraryAndKeyAsync(libID, itemKey);
    if (!item || item.deleted || !item.isRegularItem?.()) {
      throw new Error(`Regular item not found: '${itemKey}'`);
    }

    const { text, hash } = await extractIndexableText(item);
    const title = safeGetField(item, "title") || "(Untitled)";
    const chunks = chunkText(text, cfg.chunkChars, cfg.chunkOverlap, cfg.maxChunksPerItem);
    if (chunks.length === 0) {
      return { chunkCount: 0, skipped: true };
    }

    const batchSize = cfg.batchSize || 16;
    const allVectors: number[][] = [];
    for (let i = 0; i < chunks.length; i += batchSize) {
      const slice = chunks.slice(i, i + batchSize);
      const res = await this.client.embedTexts(slice);
      allVectors.push(...res.vectors);
    }

    await this.store.upsertItemVectors({
      itemKey: String(item.key),
      libraryID: Number(item.libraryID),
      contentHash: hash,
      title,
      model: cfg.model.trim(),
      chunks: chunks.map((chunkStr, idx) => ({
        chunkIndex: idx,
        lang: detectLang(chunkStr),
        text: chunkStr,
        vector: allVectors[idx],
      })),
    });

    return { chunkCount: chunks.length, skipped: false };
  }

  private async waitIfPaused(): Promise<void> {
    if (!this.pauseRequested) return;
    this.progress.state = "paused";
    await new Promise<void>((resolve) => {
      this.pauseWaiters.push(resolve);
    });
    if (!this.abortRequested) {
      this.progress.state = "indexing";
    }
  }

  public pause(): IndexProgress {
    if (this.activeJob) {
      this.pauseRequested = true;
      this.progress.state = "paused";
    }
    return this.getProgress();
  }

  public resume(): IndexProgress {
    this.pauseRequested = false;
    while (this.pauseWaiters.length > 0) {
      this.pauseWaiters.shift()?.();
    }
    if (this.activeJob && !this.abortRequested) {
      this.progress.state = "indexing";
    }
    return this.getProgress();
  }

  public abort(): IndexProgress {
    this.abortRequested = true;
    this.pauseRequested = false;
    while (this.pauseWaiters.length > 0) {
      this.pauseWaiters.shift()?.();
    }
    if (!this.activeJob) {
      this.progress.state = "idle";
    }
    return this.getProgress();
  }

  public async clearIndex(): Promise<void> {
    if (this.activeJob) {
      throw new Error("Cannot clear index while an indexing job is running. Abort it first.");
    }
    const cfg = this.getConfig();
    await this.store.open(cfg.indexDbPath);
    await this.store.clearAll();
    this.progress = {
      state: "idle",
      total: 0,
      processed: 0,
      succeeded: 0,
      skipped: 0,
      failed: 0,
      currentItemTitle: "",
      startedAt: null,
      etaSeconds: null,
      lastError: null,
    };
  }

  public startIndexJob(mode: "build" | "rebuild" | "retry_failed", libraryID?: number): IndexProgress {
    if (this.activeJob) {
      throw new Error("An indexing job is already running. Pause or abort it first.");
    }
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      throw new Error("Semantic search is disabled. Enable it before building an index.");
    }

    this.pauseRequested = false;
    this.abortRequested = false;
    this.progress = {
      state: "indexing",
      total: 0,
      processed: 0,
      succeeded: 0,
      skipped: 0,
      failed: 0,
      currentItemTitle: "Scanning library...",
      startedAt: Date.now(),
      etaSeconds: null,
      lastError: null,
    };

    this.activeJob = this.runIndexJob(mode, libraryID)
      .catch((err: any) => {
        this.progress.state = "error";
        this.progress.lastError = err?.message || String(err);
      })
      .finally(() => {
        this.activeJob = null;
      });

    return this.getProgress();
  }

  private async runIndexJob(mode: "build" | "rebuild" | "retry_failed", libraryID?: number): Promise<void> {
    const cfg = this.getConfig();
    await this.store.open(cfg.indexDbPath);

    if (mode === "rebuild") {
      await this.store.clearAll();
    }

    let targets: Array<{ itemKey: string; libraryID: number }> = [];
    if (mode === "retry_failed") {
      targets = await this.store.getFailedItemKeys();
    } else {
      const libs = libraryID
        ? [{ libraryID }]
        : (Zotero.Libraries.getAll?.() || [{ libraryID: Zotero.Libraries.userLibraryID }]);
      for (const lib of libs) {
        const s = new Zotero.Search({ libraryID: lib.libraryID });
        s.addCondition("deleted", "false");
        s.addCondition("itemType", "isNot", "attachment");
        s.addCondition("itemType", "isNot", "note");
        s.addCondition("itemType", "isNot", "annotation");
        const ids: number[] = await s.search();
        const items: any[] = await Zotero.Items.getAsync(ids);
        for (const it of items) {
          if (it && !it.deleted && it.isRegularItem?.()) {
            targets.push({ itemKey: String(it.key), libraryID: Number(it.libraryID) });
          }
        }
      }
    }

    const existingHashes = await this.store.getIndexedHashes();
    this.progress.total = targets.length;
    if (targets.length === 0) {
      this.progress.state = "completed";
      this.progress.currentItemTitle = "";
      this.progress.etaSeconds = 0;
      return;
    }

    const tStart = Date.now();
    for (const target of targets) {
      if (this.abortRequested) {
        this.progress.state = "idle";
        this.progress.currentItemTitle = "";
        this.progress.etaSeconds = null;
        return;
      }
      await this.waitIfPaused();
      if (this.abortRequested) {
        this.progress.state = "idle";
        return;
      }

      const item = await Zotero.Items.getByLibraryAndKeyAsync(target.libraryID, target.itemKey);
      if (!item || item.deleted || !item.isRegularItem?.()) {
        this.progress.skipped += 1;
        this.progress.processed += 1;
        continue;
      }

      const title = safeGetField(item, "title") || "(Untitled)";
      this.progress.currentItemTitle = title;

      try {
        const { text, hash } = await extractIndexableText(item);
        const prev = existingHashes.get(target.itemKey);
        if (mode === "build" && prev && prev.status === "indexed" && prev.hash === hash) {
          this.progress.skipped += 1;
          this.progress.processed += 1;
          continue;
        }

        const chunks = chunkText(text, cfg.chunkChars, cfg.chunkOverlap, cfg.maxChunksPerItem);
        if (chunks.length === 0) {
          this.progress.skipped += 1;
          this.progress.processed += 1;
          continue;
        }

        const batchSize = cfg.batchSize || 16;
        const vectors: number[][] = [];
        for (let i = 0; i < chunks.length; i += batchSize) {
          const slice = chunks.slice(i, i + batchSize);
          const res = await this.client.embedTexts(slice);
          vectors.push(...res.vectors);
        }

        await this.store.upsertItemVectors({
          itemKey: target.itemKey,
          libraryID: target.libraryID,
          contentHash: hash,
          title,
          model: cfg.model.trim(),
          chunks: chunks.map((chunkStr, idx) => ({
            chunkIndex: idx,
            lang: detectLang(chunkStr),
            text: chunkStr,
            vector: vectors[idx],
          })),
        });
        this.progress.succeeded += 1;
      } catch (err: any) {
        const errMsg = err?.message || String(err);
        this.progress.failed += 1;
        this.progress.lastError = errMsg;
        await this.store.markItemFailed(target.itemKey, target.libraryID, "", title, errMsg);
        if (err?.errorKind === "auth" || err?.errorKind === "forbidden" || err?.errorKind === "not_found") {
          this.progress.state = "error";
          return;
        }
      }

      this.progress.processed += 1;
      const elapsedSec = (Date.now() - tStart) / 1000;
      const activeDone = this.progress.succeeded + this.progress.failed;
      const remaining = this.progress.total - this.progress.processed;
      if (activeDone > 0 && remaining > 0) {
        this.progress.etaSeconds = Math.ceil((elapsedSec / activeDone) * remaining);
      } else {
        this.progress.etaSeconds = 0;
      }
    }

    this.progress.state = "completed";
    this.progress.currentItemTitle = "";
    this.progress.etaSeconds = 0;
  }
}
