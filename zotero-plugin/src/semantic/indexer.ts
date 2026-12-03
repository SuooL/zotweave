import type { SemanticConfig } from "../types.ts";
import { getItemCreators, getItemTags, safeGetField } from "../utils/formatters.ts";
import { htmlToPlainText } from "../utils/markdown.ts";
import { EmbeddingClient, type ApiUsageStats, type ConnectionTestResult } from "./embedding-client.ts";
import {
  buildBudgetedChunks,
  buildPdfTextSignature,
  detectLang,
  fastHash,
  isDuplicatePdfSignature,
  isSupplementaryPdf,
  l2Normalize,
  stripReferencesSection,
  type BudgetedPdfInput,
  type PdfTextSignature,
} from "./math.ts";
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

async function readAttachmentCachedText(att: any): Promise<string> {
  try {
    const cacheFile = Zotero.Fulltext?.getItemCacheFile?.(att);
    if (cacheFile && (await cacheFile.exists?.())) {
      const text = String((await Zotero.File.getContentsAsync(cacheFile)) || "");
      if (text.trim()) return text;
    }
  } catch {
    // Fall through to Zotero FTS5 pages API
  }
  try {
    if (Zotero.Fulltext?.getPages) {
      const pages = await Zotero.Fulltext.getPages(att.id);
      if (Array.isArray(pages) && pages.length > 0) {
        return pages.map((p: any) => (typeof p === "string" ? p : p?.text || "")).join("\n");
      }
    }
  } catch {
    // Ignore
  }
  return "";
}

async function extractIndexableContent(
  item: any,
  chunkSig = ""
): Promise<{ headerText: string; pdfs: BudgetedPdfInput[]; hash: string }> {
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

  let notesBlock = "";
  let annotationsBlock = "";
  const pdfs: BudgetedPdfInput[] = [];
  let attSig = "";
  let noteSig = "";
  let annSig = "";
  let totalPdfChars = 0;

  if (item.isRegularItem?.()) {
    // 1. High-priority child notes (placed BEFORE PDF body so long papers never truncate user notes)
    try {
      const noteIds: number[] = item.getNotes?.() || [];
      if (noteIds.length > 0) {
        const notes: any[] = (await Zotero.Items.getAsync(noteIds.slice(0, 10))) || [];
        const activeNotes = notes.filter((n) => n && !n.deleted);
        noteSig = activeNotes.map((n) => `${n.key}:${n.dateModified || ""}`).join(",");
        const pieces: string[] = [];
        let totalChars = 0;
        for (const n of activeNotes) {
          const plain = htmlToPlainText(n.getNote?.() || "").trim().slice(0, 2000);
          if (!plain) continue;
          if (totalChars + plain.length > 8000) {
            const rem = 8000 - totalChars;
            if (rem >= 120) pieces.push(plain.slice(0, rem));
            break;
          }
          pieces.push(plain);
          totalChars += plain.length;
        }
        if (pieces.length > 0) {
          notesBlock = `Notes:\n${pieces.join("\n\n")}`;
        }
      }
    } catch {
      // Ignore note extraction errors
    }

    // 2. Attachments: collect PDF highlights/annotations (high-priority) + deduplicated main & supplementary PDFs
    try {
      const attIds: number[] = item.getAttachments?.() || [];
      const atts: any[] = attIds.length ? (await Zotero.Items.getAsync(attIds)) || [] : [];
      const activeAtts = atts.filter((a) => a && !a.deleted);

      // 2a. PDF highlights & user comments across all attachments
      const rawAnns: Array<{ sortIndex: string; line: string; mod: string }> = [];
      for (const att of activeAtts) {
        const anns: any[] = att.getAnnotations?.() || [];
        for (const ann of anns) {
          if (!ann || ann.deleted) continue;
          const hl = String(ann.annotationText || "").trim();
          const cmt = String(ann.annotationComment || "").trim();
          if (!hl && !cmt) continue;
          const page = String(ann.annotationPageLabel || "").trim();
          const prefix = page ? `[p.${page}] ` : "";
          const line =
            hl && cmt
              ? `${prefix}"${hl}" — Note: ${cmt}`
              : hl
              ? `${prefix}"${hl}"`
              : `${prefix}Note: ${cmt}`;
          rawAnns.push({
            sortIndex: String(ann.annotationSortIndex || ""),
            line: line.slice(0, 800),
            mod: String(ann.dateModified || ""),
          });
        }
      }
      if (rawAnns.length > 0) {
        rawAnns.sort((a, b) => a.sortIndex.localeCompare(b.sortIndex));
        const annLines: string[] = [];
        let annChars = 0;
        let latestMod = "";
        for (const a of rawAnns.slice(0, 60)) {
          if (a.mod > latestMod) latestMod = a.mod;
          if (annChars + a.line.length > 8000) break;
          annLines.push(a.line);
          annChars += a.line.length;
        }
        annSig = `${rawAnns.length}:${latestMod}:${annChars}`;
        if (annLines.length > 0) {
          annotationsBlock = `Highlights & Annotations:\n${annLines.join("\n")}`;
        }
      }

      // 2b. Cached PDF fulltext: classify main vs supplementary, deduplicate identical copies, strip References
      const pdfMeta = activeAtts
        .filter(
          (a) =>
            a.attachmentContentType === "application/pdf" ||
            /\.pdf$/i.test(String(a.attachmentFilename || ""))
        )
        .map((a) => {
          const filename = String(a.attachmentFilename || "");
          const attTitle = safeGetField(a, "title");
          return {
            att: a,
            filename: filename || attTitle || String(a.key),
            isSupp: isSupplementaryPdf(filename, attTitle),
          };
        })
        .sort((a, b) => Number(a.isSupp) - Number(b.isSupp));

      const candidates = pdfMeta.slice(0, 6);
      attSig = candidates.map((p) => `${p.att.key}:${p.att.dateModified || ""}`).join(",");

      const seenSigs: PdfTextSignature[] = [];
      let mainCount = 0;
      let suppCount = 0;
      for (const p of candidates) {
        if (!p.isSupp && mainCount >= 2) continue;
        if (p.isSupp && suppCount >= 3) continue;

        const rawPdf = await readAttachmentCachedText(p.att);
        if (!rawPdf.trim()) continue;
        const cleaned = stripReferencesSection(rawPdf).trim();
        if (!cleaned) continue;

        const sig = buildPdfTextSignature(cleaned);
        if (isDuplicatePdfSignature(sig, seenSigs)) continue;
        seenSigs.push(sig);

        pdfs.push({
          label: p.filename,
          attachmentKey: String(p.att.key),
          isSupplementary: p.isSupp,
          text: cleaned,
        });
        totalPdfChars += cleaned.length;
        if (p.isSupp) suppCount += 1;
        else mainCount += 1;
      }
    } catch {
      // Ignore attachment extraction errors
    }
  }

  const headerText = [headerParts.join("\n"), notesBlock, annotationsBlock].filter(Boolean).join("\n\n").trim();
  const hash = fastHash(
    `v3|${chunkSig}|${item.key}|${item.dateModified || ""}|${attSig}|${noteSig}|${annSig}|${headerText.length}|${totalPdfChars}`
  );
  return { headerText, pdfs, hash };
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
    const resolveRegularParent = async (it: any): Promise<any | null> => {
      let cur = it;
      for (let depth = 0; depth < 2 && cur && !cur.isRegularItem?.() && cur.parentItemID; depth += 1) {
        cur = await Zotero.Items.getAsync(cur.parentItemID);
      }
      return cur?.isRegularItem?.() ? cur : null;
    };

    this.notifierID = Zotero.Notifier.registerObserver(
      {
        notify: async (event: string, type: string, ids: number[]) => {
          if (type !== "item") return;
          const cfg = this.getConfig();
          if (!cfg.enabled || !cfg.autoUpdateIndex) return;
          if (!["add", "modify", "trash", "delete"].includes(event)) return;

          const items = (await Zotero.Items.getAsync(ids)) || [];
          if (event === "trash" || event === "delete") {
            for (const it of items) {
              if (!it) continue;
              if (it.isRegularItem?.()) {
                if (it.key) this.store.deleteItem(String(it.key)).catch(() => {});
              } else {
                // Child note / attachment / annotation deleted -> re-index surviving regular parent
                const parent = await resolveRegularParent(it);
                if (parent && !parent.deleted) {
                  this.pendingAutoKeys.set(String(parent.key), Number(parent.libraryID));
                }
              }
            }
          } else {
            for (const it of items) {
              if (!it || it.deleted) continue;
              const target = await resolveRegularParent(it);
              if (target && !target.deleted) {
                this.pendingAutoKeys.set(String(target.key), Number(target.libraryID));
              }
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

    const chunkSig = `c${cfg.chunkChars}o${cfg.chunkOverlap}m${cfg.maxChunksPerItem}`;
    const { headerText, pdfs, hash } = await extractIndexableContent(item, chunkSig);
    const title = safeGetField(item, "title") || "(Untitled)";
    const chunks = buildBudgetedChunks({
      headerText,
      pdfs,
      chunkChars: cfg.chunkChars,
      overlap: cfg.chunkOverlap,
      maxChunks: cfg.maxChunksPerItem,
    });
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
    const chunkSig = `c${cfg.chunkChars}o${cfg.chunkOverlap}m${cfg.maxChunksPerItem}`;
    try {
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
          const { headerText, pdfs, hash } = await extractIndexableContent(item, chunkSig);
          const prev = existingHashes.get(target.itemKey);
          if (mode === "build" && prev && prev.status === "indexed" && prev.hash === hash) {
            this.progress.skipped += 1;
            this.progress.processed += 1;
            continue;
          }

          const chunks = buildBudgetedChunks({
            headerText,
            pdfs,
            chunkChars: cfg.chunkChars,
            overlap: cfg.chunkOverlap,
            maxChunks: cfg.maxChunksPerItem,
          });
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
    } finally {
      if (this.progress.succeeded > 0) {
        await this.store.checkpoint();
      }
    }
  }
}
