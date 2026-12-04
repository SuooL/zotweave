import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

interface PaperRecord {
  itemKey: string;
  title: string;
  creators: string[];
  year: string;
  venue: string;
  citekey: string;
  doi: string;
  lastScore: number | null;
  lastPassage: string;
  actions: string[];
  projects: string[];
  touchCount: number;
  lastSeenAt: number;
}

interface ActivityEvent {
  id: string;
  ts: number;
  sessionId: string;
  project: string;
  source: string;
  tool: string;
  category: string;
  query: string | null;
  itemKeys: string[];
  touchedCount: number;
  durationMs: number;
  isError: boolean;
  summary: string;
}

interface CollectionInfo {
  key: string;
  name: string;
  itemCount: number;
}

interface LiveSnapshot {
  ok?: boolean;
  generatedAt?: number;
  scope?: string;
  activeProject: string;
  activeCollectionKey: string;
  projects: Array<{ name: string; collectionKey: string; updatedAt: number }>;
  stats: {
    totalCalls: number;
    searchCalls: number;
    semanticCalls: number;
    readCalls: number;
    citeCalls: number;
    writeCalls: number;
    errorCalls: number;
    uniquePapers: number;
    avgLatencyMs: number;
  };
  papers: PaperRecord[];
  events: ActivityEvent[];
  zoteroOnline: boolean;
  zoteroOfflineError?: string | null;
  zoteroHealth?: Record<string, any> | null;
  semanticStatus?: Record<string, any> | null;
  collections?: CollectionInfo[];
  initialTab?: string;
  focusItemKey?: string | null;
}

type TabKey = "papers" | "activity" | "search" | "index";

const I18N = {
  en: {
    tabPapers: "Papers",
    tabActivity: "Activity",
    tabSearch: "Search Zotero",
    tabIndex: "Index & Health",
    scopeAll: "All",
    scopeToday: "Today",
    scopeSession: "Session",
    kpiPapers: "Papers Touched",
    kpiSearches: "Searches Run",
    kpiReads: "Reads / Cites / Notes",
    kpiIndex: "Semantic Index",
    refresh: "Refresh",
    bindProject: "Bind Project",
    allProjects: "Filter: All projects",
    allCollections: "Collection: Entire Library",
    filterPlaceholder: "Filter touched papers by title, author, citekey...",
    searchPlaceholder: "Search your Zotero library (concept, keyword, author, DOI)...",
    searchBtn: "Search",
    searching: "Searching...",
    emptyPapers: "No papers recorded in this scope yet. Ask Antigravity to search your Zotero library or use the Search Zotero tab.",
    emptyEvents: "No ZotWeave tool calls recorded in this scope yet.",
    emptySearch: "Enter a query above to search Zotero directly with Hybrid RRF, Int8 Semantic, FTS5, or Metadata.",
    clearLog: "Clear Activity",
    openZotero: "Open in Zotero",
    attachChat: "Attach to Chat",
    askAgent: "Ask Agent to Read",
    copyBibtex: "Copy BibTeX",
    close: "Close",
    abstract: "Abstract",
    attachments: "Attachments",
    highlights: "PDF Highlights & Comments",
    bibtex: "BibTeX Citation",
    noHighlights: "No highlights recorded on this item.",
    zoteroOnline: "Online",
    zoteroOffline: "Zotero Offline",
    btnBuild: "Build Incremental",
    btnRetry: "Retry Failed",
    btnPause: "Pause",
    btnResume: "Resume",
    btnAbort: "Abort",
    copied: "Copied to clipboard",
    attached: "Attached paper context to your next chat message",
    sentMsg: "Sent request to conversation",
    openedZotero: "Opened item in Zotero",
  },
  zh: {
    tabPapers: "已触达文献",
    tabActivity: "调用时间线",
    tabSearch: "Zotero 检索",
    tabIndex: "索引与健康",
    scopeAll: "全部",
    scopeToday: "今日",
    scopeSession: "本会话",
    kpiPapers: "触达文献（去重）",
    kpiSearches: "检索次数",
    kpiReads: "精读 / 引文 / 笔记",
    kpiIndex: "语义向量索引",
    refresh: "刷新",
    bindProject: "绑定项目",
    allProjects: "筛选：全部项目",
    allCollections: "合集：全库范围",
    filterPlaceholder: "按标题、作者、Citekey 筛选已触达文献...",
    searchPlaceholder: "直接检索 Zotero（跨语言语义、全文关键词、作者、DOI）...",
    searchBtn: "检索",
    searching: "检索中...",
    emptyPapers: "当前范围暂无文献记录。可以在对话中让 Antigravity 检索 Zotero，或直接切到「Zotero 检索」标签页查询。",
    emptyEvents: "当前范围暂无 ZotWeave 工具调用记录。",
    emptySearch: "在上方输入自然语言或关键词，零对话 Token 开销直查 Zotero（支持语义混合 RRF / 语义 / FTS5 / 元数据）。",
    clearLog: "清空记录",
    openZotero: "在 Zotero 中打开",
    attachChat: "附加到对话",
    askAgent: "让 Agent 精读",
    copyBibtex: "复制 BibTeX",
    close: "关闭",
    abstract: "摘要",
    attachments: "附件（主 PDF / 补充材料）",
    highlights: "PDF 高亮与批注",
    bibtex: "BibTeX 引文",
    noHighlights: "该文献暂无 PDF 高亮或批注。",
    zoteroOnline: "在线",
    zoteroOffline: "Zotero 未连接",
    btnBuild: "增量构建",
    btnRetry: "重试失败",
    btnPause: "暂停",
    btnResume: "继续",
    btnAbort: "中止",
    copied: "已复制到剪贴板",
    attached: "已将该文献上下文附加到你的下一条消息",
    sentMsg: "已向当前对话发送指令",
    openedZotero: "已在 Zotero 中定位该文献",
  },
};

const app = new App({ name: "ZotWeave Live", version: "0.0.3" }, {});

let lang: "en" | "zh" = "zh";
let activeTab: TabKey = "papers";
let activeScope: "all" | "today" | "session" = "all";
let filterProject = "";
let paperActionFilter = "all";
let paperTextFilter = "";
let snapshot: LiveSnapshot | null = null;
let selectedItemKey: string | null = null;
let inspectorCache = new Map<string, any>();
let inspectorLoading = false;

let searchQuery = "";
let searchMode: "hybrid" | "semantic" | "fulltext" | "metadata" = "hybrid";
let searchCollectionKey = "";
let searchYearFrom = "";
let searchBusy = false;
let searchResults: any[] = [];
let searchMeta = "";

let canCallTools = false;
let canSendMessage = false;
let canUpdateContext = false;
let pollHandle: number | null = null;
let pollInFlight = false;
let toastTimer: number | null = null;

const $app = document.getElementById("app")!;
const $main = document.getElementById("main-pane")!;
const $inspector = document.getElementById("inspector")!;
const $zoteroPill = document.getElementById("zotero-pill")!;
const $zoteroPillTxt = document.getElementById("zotero-pill-txt")!;
const $projectToggle = document.getElementById("project-toggle")!;
const $projectBar = document.getElementById("project-bar")!;
const $projNameInput = document.getElementById("proj-name-input") as HTMLInputElement;
const $projColSelect = document.getElementById("proj-col-select") as HTMLSelectElement;
const $projFilterSelect = document.getElementById("proj-filter-select") as HTMLSelectElement;
const $langBtn = document.getElementById("lang-btn")!;
const $refreshBtn = document.getElementById("refresh-btn")!;
const $toast = document.getElementById("toast")!;

function t(key: keyof typeof I18N.en): string {
  return (I18N[lang] || I18N.en)[key];
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showToast(msg: string): void {
  $toast.textContent = msg;
  $toast.classList.add("show");
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $toast.classList.remove("show"), 2200);
}

function fmtRelTime(ts: number): string {
  if (!ts) return "";
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return `${diff}s`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86400)}d`;
}

function fmtNum(n: number | undefined | null): string {
  return Number(n || 0).toLocaleString();
}

function parseToolRes(res: any): any {
  if (!res) return null;
  if (res.structuredContent && typeof res.structuredContent === "object") return res.structuredContent;
  const txt = res.content?.find((c: any) => c?.type === "text")?.text;
  if (!txt) return null;
  try {
    return JSON.parse(txt);
  } catch {
    return { raw: txt };
  }
}

async function copyText(str: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(str);
    showToast(t("copied"));
  } catch {
    const ta = document.createElement("textarea");
    ta.value = str;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast(t("copied"));
  }
}

function applyI18nChrome(): void {
  document.querySelectorAll("[data-t]").forEach((node) => {
    const k = node.getAttribute("data-t") as keyof typeof I18N.en;
    if (k && I18N[lang][k]) node.textContent = I18N[lang][k];
  });
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    const sc = btn.getAttribute("data-scope");
    if (sc === "all") btn.textContent = t("scopeAll");
    else if (sc === "today") btn.textContent = t("scopeToday");
    else if (sc === "session") btn.textContent = t("scopeSession");
  });
  document.getElementById("lbl-kpi-papers")!.textContent = t("kpiPapers");
  document.getElementById("lbl-kpi-searches")!.textContent = t("kpiSearches");
  document.getElementById("lbl-kpi-reads")!.textContent = t("kpiReads");
  document.getElementById("lbl-kpi-index")!.textContent = t("kpiIndex");
  document.getElementById("proj-save-btn")!.textContent = t("bindProject");
  $refreshBtn.textContent = t("refresh");
  $langBtn.textContent = lang === "zh" ? "EN" : "中文";
}

function renderChrome(): void {
  if (!snapshot) return;
  const s = snapshot;
  const h = s.zoteroHealth;
  if (s.zoteroOnline && h) {
    $zoteroPill.className = "status-pill ok";
    $zoteroPillTxt.textContent = `Zotero ${h.zoteroVersion || ""} :${h.port || 23121}`;
  } else {
    $zoteroPill.className = "status-pill err";
    $zoteroPillTxt.textContent = t("zoteroOffline");
  }

  $projectToggle.textContent = `${lang === "zh" ? "项目" : "Project"}: ${s.activeProject || "Default"}`;
  if (!$projNameInput.matches(":focus")) {
    $projNameInput.value = s.activeProject || "Default";
  }

  // Collections dropdown
  const cols = s.collections || [];
  $projColSelect.textContent = "";
  $projColSelect.appendChild(new Option(t("allCollections"), ""));
  for (const c of cols) {
    $projColSelect.appendChild(new Option(`${c.name} (${c.itemCount})`, c.key));
  }
  $projColSelect.value = s.activeCollectionKey || "";

  // Project filter dropdown
  $projFilterSelect.textContent = "";
  $projFilterSelect.appendChild(new Option(t("allProjects"), ""));
  for (const p of s.projects || []) {
    $projFilterSelect.appendChild(new Option(`${lang === "zh" ? "仅看项目" : "Project"}: ${p.name}`, p.name));
  }
  $projFilterSelect.value = filterProject;

  // KPIs
  const st = s.stats;
  document.getElementById("kpi-papers")!.textContent = fmtNum(st.uniquePapers);
  document.getElementById("kpi-papers-sub")!.textContent = `${fmtNum(st.totalCalls)} ${lang === "zh" ? "次调用" : "calls"}`;
  document.getElementById("kpi-searches")!.textContent = fmtNum(st.searchCalls);
  document.getElementById("kpi-searches-sub")!.textContent = `${fmtNum(st.semanticCalls)} ${lang === "zh" ? "次语义检索" : "semantic"}`;
  const deepCount = st.readCalls + st.citeCalls + st.writeCalls;
  document.getElementById("kpi-reads")!.textContent = fmtNum(deepCount);
  document.getElementById("kpi-reads-sub")!.textContent =
    `${st.readCalls}R · ${st.citeCalls}C · ${st.writeCalls}W · ${st.avgLatencyMs}ms`;

  const idx = s.semanticStatus?.index;
  const prog = s.semanticStatus?.progress;
  if (idx) {
    document.getElementById("kpi-index")!.textContent = fmtNum(idx.indexedItems);
    const progTag = prog?.state === "indexing" ? ` (${prog.processed}/${prog.total})` : "";
    document.getElementById("kpi-index-sub")!.textContent =
      `${fmtNum(idx.totalVectors)} Int8 · ${idx.dbSizeMB ?? 0} MB${progTag}`;
  } else {
    document.getElementById("kpi-index")!.textContent = "—";
    document.getElementById("kpi-index-sub")!.textContent = s.zoteroOnline ? "Disabled" : t("zoteroOffline");
  }

  document.getElementById("cnt-papers")!.textContent = String(s.papers?.length || 0);
  document.getElementById("cnt-events")!.textContent = String(s.events?.length || 0);

  document.querySelectorAll(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-scope") === activeScope);
  });
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-tab") === activeTab);
  });
}

function renderPaperCard(p: {
  itemKey: string;
  title: string;
  creators: string[];
  year: string;
  venue: string;
  citekey: string;
  score: number | null;
  passage: string;
  actions: string[];
  touchCount?: number;
  lastSeenAt?: number;
}): HTMLElement {
  const card = el("div", `card${selectedItemKey === p.itemKey ? " selected" : ""}`);
  card.onclick = () => void openInspector(p.itemKey);

  card.appendChild(el("div", "paper-title", p.title || `(Item ${p.itemKey})`));

  const meta = el("div", "paper-meta");
  if (p.creators.length > 0) {
    const authors = p.creators.length > 3 ? `${p.creators.slice(0, 3).join(", ")} et al.` : p.creators.join(", ");
    meta.appendChild(el("span", "", authors));
  }
  if (p.year) meta.appendChild(el("span", "", `· ${p.year}`));
  if (p.venue) meta.appendChild(el("span", "", `· ${p.venue.slice(0, 44)}`));
  if (p.lastSeenAt) meta.appendChild(el("span", "", `· ${fmtRelTime(p.lastSeenAt)}`));
  card.appendChild(meta);

  const badges = el("div", "badges");
  badges.appendChild(el("span", "badge mono", p.citekey || p.itemKey));
  if (p.score !== null && Number.isFinite(p.score)) {
    badges.appendChild(el("span", "badge semantic", `sim ${p.score.toFixed(3)}`));
  }
  for (const act of p.actions) {
    badges.appendChild(el("span", `badge ${act}`, act));
  }
  if (p.touchCount && p.touchCount > 1) {
    badges.appendChild(el("span", "badge", `×${p.touchCount}`));
  }
  card.appendChild(badges);

  if (p.passage) {
    card.appendChild(el("div", "snippet", p.passage));
  }

  return card;
}

function renderPapersTab(): void {
  const toolbar = el("div", "toolbar");
  const filterInput = el("input", "ctrl") as HTMLInputElement;
  filterInput.type = "text";
  filterInput.placeholder = t("filterPlaceholder");
  filterInput.value = paperTextFilter;
  filterInput.style.flex = "1";
  filterInput.style.minWidth = "170px";
  filterInput.oninput = () => {
    paperTextFilter = filterInput.value;
    renderPapersListOnly();
  };
  toolbar.appendChild(filterInput);

  for (const [k, label] of [
    ["all", lang === "zh" ? "全部" : "All"],
    ["semantic", lang === "zh" ? "语义" : "Semantic"],
    ["read", lang === "zh" ? "已精读" : "Read"],
    ["cited", lang === "zh" ? "引文" : "Cited"],
    ["note", lang === "zh" ? "笔记" : "Notes"],
  ]) {
    const chip = el("button", `chip${paperActionFilter === k ? " active" : ""}`, label);
    chip.type = "button";
    chip.onclick = () => {
      paperActionFilter = k;
      renderMain();
    };
    toolbar.appendChild(chip);
  }
  $main.appendChild(toolbar);

  const listWrap = el("div", "list");
  listWrap.id = "papers-list-wrap";
  $main.appendChild(listWrap);
  renderPapersListOnly();
}

function renderPapersListOnly(): void {
  const wrap = document.getElementById("papers-list-wrap");
  if (!wrap) return;
  wrap.textContent = "";
  const q = paperTextFilter.trim().toLowerCase();
  const items = (snapshot?.papers || []).filter((p) => {
    if (paperActionFilter !== "all" && !(p.actions || []).includes(paperActionFilter)) {
      if (!(paperActionFilter === "note" && (p.actions || []).includes("written"))) return false;
    }
    if (q) {
      const hay = `${p.title} ${p.creators.join(" ")} ${p.citekey} ${p.itemKey} ${p.venue}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (items.length === 0) {
    wrap.appendChild(el("div", "empty", t("emptyPapers")));
    return;
  }
  for (const p of items) {
    wrap.appendChild(
      renderPaperCard({
        itemKey: p.itemKey,
        title: p.title,
        creators: p.creators || [],
        year: p.year || "",
        venue: p.venue || "",
        citekey: p.citekey || "",
        score: p.lastScore,
        passage: p.lastPassage || "",
        actions: p.actions || [],
        touchCount: p.touchCount,
        lastSeenAt: p.lastSeenAt,
      })
    );
  }
}

function renderActivityTab(): void {
  const bar = el("div", "toolbar");
  bar.style.justifyContent = "space-between";
  bar.appendChild(
    el(
      "span",
      "paper-meta",
      lang === "zh"
        ? `共 ${snapshot?.events?.length || 0} 条实时调用记录`
        : `${snapshot?.events?.length || 0} recorded tool calls`
    )
  );
  const clearBtn = el("button", "btn btn-sm", t("clearLog"));
  clearBtn.type = "button";
  clearBtn.onclick = async () => {
    if (!canCallTools) return;
    const res = await app.callServerTool({ name: "zotweave_ui_clear_activity", arguments: {} });
    const parsed = parseToolRes(res);
    if (parsed) {
      snapshot = parsed;
      selectedItemKey = null;
      $inspector.classList.remove("open");
      renderAll();
    }
  };
  bar.appendChild(clearBtn);
  $main.appendChild(bar);

  const events = snapshot?.events || [];
  if (events.length === 0) {
    $main.appendChild(el("div", "empty", t("emptyEvents")));
    return;
  }

  const list = el("div", "list");
  for (const ev of events) {
    const row = el("div", "ev-row");
    const body = el("div", "ev-body");
    const head = el("div", "ev-head");
    head.appendChild(el("span", `badge ${ev.isError ? "err" : ev.category}`, ev.isError ? "ERR" : ev.category.toUpperCase()));
    head.appendChild(el("span", "ev-tool", ev.tool.replace(/^zotweave_/, "")));
    if (ev.source === "ui") head.appendChild(el("span", "badge", "UI"));
    if (ev.project && ev.project !== "Default") head.appendChild(el("span", "badge", ev.project));
    head.appendChild(el("span", "ev-meta", `${ev.durationMs}ms · ${fmtRelTime(ev.ts)}`));
    body.appendChild(head);
    body.appendChild(el("div", "ev-summary", ev.summary));

    if (ev.itemKeys && ev.itemKeys.length > 0) {
      const pills = el("div", "badges");
      for (const k of ev.itemKeys.slice(0, 6)) {
        const b = el("button", "chip", k);
        b.type = "button";
        b.style.padding = "1px 7px";
        b.style.fontFamily = "var(--mono)";
        b.onclick = () => void openInspector(k);
        pills.appendChild(b);
      }
      if (ev.itemKeys.length > 6) {
        pills.appendChild(el("span", "badge", `+${ev.itemKeys.length - 6}`));
      }
      body.appendChild(pills);
    }

    row.appendChild(body);
    list.appendChild(row);
  }
  $main.appendChild(list);
}

function renderSearchTab(): void {
  const form = el("form", "search-box");
  const input = el("input", "ctrl") as HTMLInputElement;
  input.type = "text";
  input.placeholder = t("searchPlaceholder");
  input.value = searchQuery;
  input.oninput = () => {
    searchQuery = input.value;
  };
  const submit = el("button", "btn btn-primary", searchBusy ? t("searching") : t("searchBtn"));
  submit.type = "submit";
  submit.disabled = searchBusy || !snapshot?.zoteroOnline;
  form.appendChild(input);
  form.appendChild(submit);
  form.onsubmit = async (e) => {
    e.preventDefault();
    await runInteractiveSearch();
  };
  $main.appendChild(form);

  const controls = el("div", "toolbar");
  for (const [m, lbl] of [
    ["hybrid", lang === "zh" ? "混合 RRF" : "Hybrid RRF"],
    ["semantic", lang === "zh" ? "纯语义" : "Semantic"],
    ["fulltext", "FTS5"],
    ["metadata", lang === "zh" ? "元数据" : "Metadata"],
  ] as const) {
    const chip = el("button", `chip${searchMode === m ? " active" : ""}`, lbl);
    chip.type = "button";
    chip.onclick = () => {
      searchMode = m;
      renderMain();
    };
    controls.appendChild(chip);
  }

  const colSel = el("select", "ctrl") as HTMLSelectElement;
  colSel.appendChild(new Option(t("allCollections"), ""));
  for (const c of snapshot?.collections || []) {
    colSel.appendChild(new Option(`${c.name} (${c.itemCount})`, c.key));
  }
  colSel.value = searchCollectionKey || snapshot?.activeCollectionKey || "";
  colSel.onchange = () => {
    searchCollectionKey = colSel.value;
  };
  controls.appendChild(colSel);

  const yrInput = el("input", "ctrl") as HTMLInputElement;
  yrInput.type = "number";
  yrInput.placeholder = lang === "zh" ? "年份 ≥" : "Year ≥";
  yrInput.style.width = "82px";
  yrInput.value = searchYearFrom;
  yrInput.oninput = () => {
    searchYearFrom = yrInput.value;
  };
  controls.appendChild(yrInput);
  $main.appendChild(controls);

  if (searchMeta) {
    $main.appendChild(el("div", "paper-meta", searchMeta));
  }

  if (searchResults.length === 0) {
    $main.appendChild(el("div", "empty", t("emptySearch")));
    return;
  }

  const list = el("div", "list");
  for (const r of searchResults) {
    const creators = Array.isArray(r.creators)
      ? r.creators.map((c: any) => (typeof c === "string" ? c : c?.name || "")).filter(Boolean)
      : [];
    const actions: string[] = [];
    if (searchMode === "hybrid" || searchMode === "semantic") actions.push("semantic");
    else actions.push("searched");
    list.appendChild(
      renderPaperCard({
        itemKey: String(r.itemKey || r.key || ""),
        title: String(r.title || ""),
        creators,
        year: r.year ? String(r.year) : "",
        venue: String(r.publicationTitle || r.venue || ""),
        citekey: String(r.citationKey || r.citekey || ""),
        score: typeof r.semanticScore === "number" ? r.semanticScore : null,
        passage: String(r.matchedPassage || r.snippet || r.abstract || "").slice(0, 280),
        actions,
      })
    );
  }
  $main.appendChild(list);
}

async function runInteractiveSearch(): Promise<void> {
  const q = searchQuery.trim();
  if (!q || !canCallTools) return;
  searchBusy = true;
  renderMain();
  try {
    const args: Record<string, unknown> = { query: q, mode: searchMode, limit: 20 };
    const col = searchCollectionKey || snapshot?.activeCollectionKey || "";
    if (col) args.collectionKey = col;
    const yf = parseInt(searchYearFrom, 10);
    if (Number.isInteger(yf) && yf >= 1900) args.yearFrom = yf;

    const res = await app.callServerTool({ name: "zotweave_ui_search", arguments: args });
    const parsed = parseToolRes(res);
    if (parsed?.ok) {
      searchResults = parsed.results || [];
      searchMeta =
        lang === "zh"
          ? `命中 ${parsed.count} 篇 · 模式 ${parsed.mode} · 耗时 ${parsed.durationMs}ms`
          : `${parsed.count} results · mode ${parsed.mode} · ${parsed.durationMs}ms`;
      void pollSnapshot();
    } else {
      searchResults = [];
      searchMeta = parsed?.error || "Search failed";
    }
  } catch (err: any) {
    searchMeta = err?.message || String(err);
  } finally {
    searchBusy = false;
    renderMain();
  }
}

function renderIndexTab(): void {
  const h = snapshot?.zoteroHealth;
  const sem = snapshot?.semanticStatus;
  const idx = sem?.index;
  const prog = sem?.progress;
  const usage = sem?.apiUsage;

  // Card 1: Zotero Service Health
  const c1 = el("div", "card card-static");
  c1.appendChild(el("div", "insp-label", lang === "zh" ? "Zotero 本地 MCP 服务" : "Zotero Local MCP Service"));
  const g1 = el("div", "kv-grid");
  g1.style.marginTop = "8px";
  const addKv = (grid: HTMLElement, k: string, v: string) => {
    const item = el("div", "kv-item");
    item.appendChild(el("span", "kv-k", k));
    item.appendChild(el("span", "kv-v", v));
    grid.appendChild(item);
  };
  if (snapshot?.zoteroOnline && h) {
    addKv(g1, "Zotero / Plugin", `${h.zoteroVersion || "?"} · v${h.pluginVersion || "?"}`);
    addKv(g1, "Endpoint", `http://${h.bindHost || "127.0.0.1"}:${h.port || 23121}/mcp`);
    addKv(g1, "Mode / Preset", `${h.mode || "?"} · ${h.contentPreset || "?"}`);
    addKv(g1, "Tools / BBT", `${h.toolCount || 23} tools · Better BibTeX ${h.betterBibTeX ? "ON" : "OFF"}`);
    if (h.indexStats) {
      addKv(
        g1,
        "Zotero FTS5",
        `${fmtNum(h.indexStats.indexed)} indexed · ${fmtNum(h.indexStats.notesIndexed)} notes`
      );
    }
    addKv(g1, "Libraries", String(h.librariesCount ?? 1));
  } else {
    addKv(g1, "Status", snapshot?.zoteroOfflineError || t("zoteroOffline"));
  }
  c1.appendChild(g1);
  $main.appendChild(c1);

  // Card 2: Semantic Index & Progress
  const c2 = el("div", "card card-static");
  c2.appendChild(el("div", "insp-label", lang === "zh" ? "本地 Int8 语义向量引擎" : "Local Int8 Semantic Vector Engine"));
  const g2 = el("div", "kv-grid");
  g2.style.marginTop = "8px";
  if (sem && idx) {
    addKv(g2, "Embedding URL", String(sem.baseUrl || "—"));
    addKv(g2, "Model / Dims", `${sem.model || "—"} (${idx.storedDimensions || sem.configuredDimensions || "auto"})`);
    addKv(g2, "Indexed / Failed", `${fmtNum(idx.indexedItems)} ok · ${fmtNum(idx.failedItems)} failed`);
    addKv(g2, "Vectors / Size", `${fmtNum(idx.totalVectors)} Int8 · ${idx.dbSizeMB ?? 0} MB`);
    addKv(g2, "API Tokens / Calls", `${fmtNum(usage?.totalTokens)} tok · ${fmtNum(usage?.totalRequests)} req`);
    addKv(g2, "Task State", String(prog?.state || "idle"));
  } else {
    addKv(g2, "Status", lang === "zh" ? "语义服务未初始化或 Zotero 离线" : "Semantic service unavailable");
  }
  c2.appendChild(g2);

  if (prog && prog.total > 0) {
    const pct = Math.min(100, Math.round((prog.processed / prog.total) * 100));
    const track = el("div", "prog-track");
    track.style.marginTop = "10px";
    const fill = el("div", "prog-fill");
    fill.style.width = `${pct}%`;
    track.appendChild(fill);
    c2.appendChild(track);
    const pTxt = `${prog.processed}/${prog.total} (${pct}%) · ok=${prog.succeeded} fail=${prog.failed}` +
      (prog.etaSeconds && prog.state === "indexing" ? ` · ETA ${prog.etaSeconds}s` : "") +
      (prog.currentItemTitle ? ` · ${prog.currentItemTitle.slice(0, 48)}` : "");
    const pEl = el("div", "paper-meta", pTxt);
    pEl.style.marginTop = "5px";
    c2.appendChild(pEl);
  }
  if (prog?.lastError) {
    const errEl = el("div", "snippet", `Last error: ${prog.lastError}`);
    errEl.style.borderLeftColor = "var(--accent)";
    c2.appendChild(errEl);
  }

  const actions = el("div", "toolbar");
  actions.style.marginTop = "10px";
  const runIdxAction = async (action: string) => {
    if (!canCallTools) return;
    const res = await app.callServerTool({ name: "zotweave_ui_index_action", arguments: { action } });
    const parsed = parseToolRes(res);
    showToast(parsed?.ok ? `Index: ${action}` : parsed?.error || `Failed: ${action}`);
    void pollSnapshot();
  };

  for (const [act, label, primary] of [
    ["build", t("btnBuild"), true],
    ["retry_failed", t("btnRetry"), false],
    ["pause", t("btnPause"), false],
    ["resume", t("btnResume"), false],
    ["abort", t("btnAbort"), false],
  ] as const) {
    const b = el("button", `btn btn-sm${primary ? " btn-primary" : ""}`, label);
    b.type = "button";
    b.disabled = !snapshot?.zoteroOnline;
    b.onclick = () => void runIdxAction(act);
    actions.appendChild(b);
  }
  c2.appendChild(actions);
  $main.appendChild(c2);
}

function renderMain(): void {
  $main.textContent = "";
  if (activeTab === "papers") renderPapersTab();
  else if (activeTab === "activity") renderActivityTab();
  else if (activeTab === "search") renderSearchTab();
  else renderIndexTab();
}

async function openInspector(itemKey: string): Promise<void> {
  selectedItemKey = itemKey;
  $inspector.classList.add("open");
  renderMain();
  if (!inspectorCache.has(itemKey) && canCallTools) {
    inspectorLoading = true;
    renderInspector();
    try {
      const res = await app.callServerTool({ name: "zotweave_ui_item_detail", arguments: { itemKey } });
      const parsed = parseToolRes(res);
      if (parsed) inspectorCache.set(itemKey, parsed);
    } catch {
      // Ignore
    } finally {
      inspectorLoading = false;
    }
  }
  renderInspector();
}

function renderInspector(): void {
  $inspector.textContent = "";
  if (!selectedItemKey) {
    $inspector.classList.remove("open");
    return;
  }

  const cached = inspectorCache.get(selectedItemKey);
  const paper = (snapshot?.papers || []).find((p) => p.itemKey === selectedItemKey);
  const item = cached?.item || {};
  const title = String(item.title || paper?.title || `Item ${selectedItemKey}`);
  const citekey = String(item.citationKey || paper?.citekey || selectedItemKey);

  const head = el("div", "insp-head");
  const titleWrap = el("div");
  titleWrap.appendChild(el("div", "paper-title", title));
  const sub = [
    Array.isArray(item.creators) ? item.creators.slice(0, 4).join(", ") : paper?.creators?.slice(0, 4).join(", "),
    item.year || paper?.year,
    item.publicationTitle || paper?.venue,
  ]
    .filter(Boolean)
    .join(" · ");
  if (sub) titleWrap.appendChild(el("div", "paper-meta", sub));
  head.appendChild(titleWrap);

  const closeBtn = el("button", "btn btn-sm btn-ghost", t("close"));
  closeBtn.type = "button";
  closeBtn.onclick = () => {
    selectedItemKey = null;
    $inspector.classList.remove("open");
    renderMain();
  };
  head.appendChild(closeBtn);
  $inspector.appendChild(head);

  // Action buttons
  const actBar = el("div", "toolbar");
  const openBtn = el("button", "btn btn-sm btn-primary", t("openZotero"));
  openBtn.type = "button";
  openBtn.onclick = async () => {
    if (!canCallTools || !selectedItemKey) return;
    const res = await app.callServerTool({ name: "zotweave_ui_open_zotero", arguments: { itemKey: selectedItemKey } });
    const parsed = parseToolRes(res);
    showToast(parsed?.ok ? t("openedZotero") : parsed?.error || "Failed to open Zotero");
  };
  actBar.appendChild(openBtn);

  if (canUpdateContext) {
    const attachBtn = el("button", "btn btn-sm", t("attachChat"));
    attachBtn.type = "button";
    attachBtn.onclick = async () => {
      const anns = (cached?.annotations || []).slice(0, 6);
      const hlLines = anns
        .map((a: any) => `- [p.${a.pageLabel || "?"}] "${a.text || ""}"${a.comment ? ` — ${a.comment}` : ""}`)
        .join("\n");
      const ctxText = [
        `Selected Zotero Paper (itemKey: ${selectedItemKey}, citekey: ${citekey}):`,
        `Title: ${title}`,
        sub ? `Meta: ${sub}` : "",
        item.DOI ? `DOI: ${item.DOI}` : "",
        item.abstractNote ? `Abstract: ${String(item.abstractNote).slice(0, 1200)}` : "",
        hlLines ? `Highlights:\n${hlLines}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      try {
        await app.updateModelContext({ content: [{ type: "text", text: ctxText }] });
        showToast(t("attached"));
      } catch (err: any) {
        showToast(err?.message || "Failed to attach context");
      }
    };
    actBar.appendChild(attachBtn);
  }

  if (canSendMessage) {
    const askBtn = el("button", "btn btn-sm", t("askAgent"));
    askBtn.type = "button";
    askBtn.onclick = async () => {
      const prompt =
        lang === "zh"
          ? `请使用 ZotWeave 精读这篇文献（itemKey: ${selectedItemKey}，标题：《${title}》），结合它的 PDF 正文与我的高亮批注，总结核心方法、主要结果和局限性。`
          : `Please use ZotWeave to read this paper (itemKey: ${selectedItemKey}, title: "${title}") along with my PDF highlights, and summarize its methodology, key findings, and limitations.`;
      try {
        await app.sendMessage({ role: "user", content: [{ type: "text", text: prompt }] });
        showToast(t("sentMsg"));
      } catch (err: any) {
        showToast(err?.message || "Failed to send message");
      }
    };
    actBar.appendChild(askBtn);
  }

  if (cached?.bibtex) {
    const bibBtn = el("button", "btn btn-sm", t("copyBibtex"));
    bibBtn.type = "button";
    bibBtn.onclick = () => void copyText(String(cached.bibtex));
    actBar.appendChild(bibBtn);
  }
  $inspector.appendChild(actBar);

  if (inspectorLoading && !cached) {
    $inspector.appendChild(el("div", "empty", lang === "zh" ? "正在加载文献详情与批注..." : "Loading item details..."));
    return;
  }

  // Tags & DOI
  const tags = Array.isArray(item.tags) ? item.tags : [];
  if (tags.length > 0 || item.DOI) {
    const b = el("div", "badges");
    b.appendChild(el("span", "badge mono", citekey));
    if (item.DOI) b.appendChild(el("span", "badge mono", `DOI: ${item.DOI}`));
    for (const tg of tags.slice(0, 10)) b.appendChild(el("span", "badge", `#${tg}`));
    $inspector.appendChild(b);
  }

  // Abstract
  const abs = String(item.abstractNote || item.abstract || "").trim();
  if (abs) {
    const sec = el("div", "insp-section");
    sec.appendChild(el("div", "insp-label", t("abstract")));
    sec.appendChild(el("div", "insp-text", abs));
    $inspector.appendChild(sec);
  }

  // Attachments
  const atts = Array.isArray(item.attachments) ? item.attachments : [];
  if (atts.length > 0) {
    const sec = el("div", "insp-section");
    sec.appendChild(el("div", "insp-label", `${t("attachments")} (${atts.length})`));
    for (const a of atts) {
      const fname = String(a.filename || a.title || a.attachmentKey || "");
      const isSupp = /(?:moesm|esm|mmc\d+|_sm|supp\d*|supplementary|-si|^ds_)/i.test(fname);
      const row = el("div", "paper-meta");
      row.appendChild(el("span", `badge ${isSupp ? "write" : "read"}`, isSupp ? "SUPP" : "MAIN"));
      row.appendChild(el("span", "", fname));
      sec.appendChild(row);
    }
    $inspector.appendChild(sec);
  }

  // Highlights
  const anns = Array.isArray(cached?.annotations) ? cached.annotations : [];
  const hlSec = el("div", "insp-section");
  hlSec.appendChild(el("div", "insp-label", `${t("highlights")} (${cached?.annotationTotal ?? anns.length})`));
  if (anns.length === 0) {
    hlSec.appendChild(el("div", "paper-meta", t("noHighlights")));
  } else {
    for (const a of anns.slice(0, 15)) {
      const box = el("div", "hl-item");
      const pg = a.pageLabel ? `[p.${a.pageLabel}] ` : "";
      if (a.text) box.appendChild(el("div", "", `${pg}"${a.text}"`));
      if (a.comment) box.appendChild(el("div", "hl-comment", `${pg && !a.text ? pg : ""}${a.comment}`));
      hlSec.appendChild(box);
    }
  }
  $inspector.appendChild(hlSec);

  // BibTeX
  if (cached?.bibtex) {
    const bibSec = el("div", "insp-section");
    bibSec.appendChild(el("div", "insp-label", t("bibtex")));
    bibSec.appendChild(el("pre", "code-box", String(cached.bibtex)));
    $inspector.appendChild(bibSec);
  }
}

function renderAll(): void {
  applyI18nChrome();
  renderChrome();
  renderMain();
  if (selectedItemKey) renderInspector();
}

async function pollSnapshot(includeCollections = false): Promise<void> {
  if (!canCallTools || pollInFlight) return;
  pollInFlight = true;
  try {
    const res = await app.callServerTool({
      name: "zotweave_ui_snapshot",
      arguments: { scope: activeScope, project: filterProject, includeCollections },
    });
    const parsed = parseToolRes(res);
    if (parsed && parsed.ok) {
      snapshot = parsed;
      renderAll();
      scheduleNextPoll();
    }
  } catch {
    // Ignore transient polling errors
  } finally {
    pollInFlight = false;
  }
}

function scheduleNextPoll(): void {
  if (pollHandle) window.clearTimeout(pollHandle);
  const indexing = snapshot?.semanticStatus?.progress?.state === "indexing";
  const delay = indexing ? 1500 : 3500;
  pollHandle = window.setTimeout(() => void pollSnapshot(false), delay);
}

// Wire static DOM controls
document.querySelectorAll(".seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeScope = (btn.getAttribute("data-scope") as any) || "all";
    void pollSnapshot(false);
  });
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTab = (btn.getAttribute("data-tab") as TabKey) || "papers";
    renderChrome();
    renderMain();
  });
});

$langBtn.addEventListener("click", () => {
  lang = lang === "zh" ? "en" : "zh";
  renderAll();
});

$refreshBtn.addEventListener("click", () => {
  inspectorCache.clear();
  void pollSnapshot(true);
});

$projectToggle.addEventListener("click", () => {
  $projectBar.classList.toggle("open");
});

document.getElementById("proj-save-btn")!.addEventListener("click", async () => {
  if (!canCallTools) return;
  const proj = $projNameInput.value.trim() || "Default";
  const col = $projColSelect.value || "";
  await app.callServerTool({ name: "zotweave_ui_set_project", arguments: { project: proj, collectionKey: col } });
  $projectBar.classList.remove("open");
  showToast(`${lang === "zh" ? "已绑定项目" : "Bound project"}: ${proj}`);
  void pollSnapshot(false);
});

$projFilterSelect.addEventListener("change", () => {
  filterProject = $projFilterSelect.value || "";
  void pollSnapshot(false);
});

function applyHostContext(ctx: any): void {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (typeof ctx.locale === "string") {
    lang = ctx.locale.toLowerCase().startsWith("zh") ? "zh" : "en";
  }
  $app.classList.toggle("inline-mode", Boolean(ctx.containerDimensions?.maxHeight));
}

// Register handlers BEFORE connect() per MCP Apps spec
app.ontoolinput = ({ arguments: args }: any) => {
  if (args && typeof args === "object") {
    if (args.tab && ["papers", "activity", "search", "index"].includes(args.tab)) {
      activeTab = args.tab;
    }
    if (args.focusItemKey) {
      selectedItemKey = String(args.focusItemKey);
    }
  }
};

app.ontoolresult = (result: any) => {
  const data = parseToolRes(result);
  if (data && data.ok) {
    snapshot = data;
    if (data.initialTab && ["papers", "activity", "search", "index"].includes(data.initialTab)) {
      activeTab = data.initialTab;
    }
    renderAll();
    if (data.focusItemKey) {
      void openInspector(String(data.focusItemKey));
    }
    scheduleNextPoll();
  }
};

app.onhostcontextchanged = (ctx: any) => {
  applyHostContext(ctx);
  renderAll();
};

async function boot(): Promise<void> {
  try {
    await app.connect();
    applyHostContext(app.getHostContext());
    const caps = app.getHostCapabilities();
    canCallTools = caps?.serverTools !== undefined;
    canSendMessage = Boolean(caps?.message);
    canUpdateContext = Boolean(caps?.updateModelContext);
    applyI18nChrome();
    if (!snapshot) {
      await pollSnapshot(true);
    } else {
      renderAll();
      scheduleNextPoll();
    }
  } catch (err: any) {
    $main.textContent = "";
    $main.appendChild(el("div", "empty", `Failed to connect ZotWeave Live: ${err?.message || String(err)}`));
  }
}

void boot();
