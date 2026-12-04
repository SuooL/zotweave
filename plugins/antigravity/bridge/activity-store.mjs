/**
 * Zero-dependency persistent telemetry & touched-paper store for ZotWeave Live.
 * Persists compact JSONL activity events and deduplicated paper / project state
 * under --data-dir (e.g. ~/.gemini/antigravity/plugin_data/zotweave).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_EVENTS = 300;
const MAX_PAPERS = 400;

export function classifyToolCategory(toolName) {
  const n = String(toolName || "");
  if (
    n === "zotweave_semantic_search" ||
    n === "zotweave_find_similar" ||
    n === "zotweave_search" ||
    n === "zotweave_search_fulltext" ||
    n === "zotweave_search_annotations"
  ) {
    return "search";
  }
  if (n === "zotweave_get_item" || n === "zotweave_read_content" || n === "zotweave_get_annotations") {
    return "read";
  }
  if (n === "zotweave_export_citation" || n === "zotweave_list_citation_styles") {
    return "cite";
  }
  if (
    n === "zotweave_add_by_identifier" ||
    n === "zotweave_create_item" ||
    n === "zotweave_update_item" ||
    n === "zotweave_manage_tags" ||
    n === "zotweave_upsert_note" ||
    n === "zotweave_manage_collection" ||
    n === "zotweave_trash_items"
  ) {
    return "write";
  }
  if (n === "zotweave_semantic_status" || n === "zotweave_manage_index") {
    return "index";
  }
  return "browse";
}

function actionBadgeForTool(toolName) {
  switch (toolName) {
    case "zotweave_semantic_search":
    case "zotweave_find_similar":
      return "semantic";
    case "zotweave_search":
    case "zotweave_search_fulltext":
    case "zotweave_search_annotations":
      return "searched";
    case "zotweave_read_content":
    case "zotweave_get_item":
      return "read";
    case "zotweave_get_annotations":
      return "annotated";
    case "zotweave_export_citation":
      return "cited";
    case "zotweave_upsert_note":
      return "note";
    case "zotweave_add_by_identifier":
    case "zotweave_create_item":
    case "zotweave_update_item":
    case "zotweave_manage_tags":
    case "zotweave_manage_collection":
      return "written";
    default:
      return "viewed";
  }
}

export function parseToolPayload(mcpResult) {
  if (!mcpResult || typeof mcpResult !== "object") return null;
  if (mcpResult.structuredContent && typeof mcpResult.structuredContent === "object") {
    return mcpResult.structuredContent;
  }
  const firstText = Array.isArray(mcpResult.content)
    ? mcpResult.content.find((c) => c && c.type === "text" && typeof c.text === "string")?.text
    : null;
  if (!firstText) return null;
  try {
    return JSON.parse(firstText);
  } catch {
    return null;
  }
}

function normalizePaperCandidate(obj, fallbackAction) {
  if (!obj || typeof obj !== "object") return null;
  const itemKey = String(obj.itemKey || obj.key || obj.seedItemKey || "").trim();
  if (!itemKey || itemKey.length < 4) return null;

  const creators = Array.isArray(obj.creators)
    ? obj.creators.map((c) => (typeof c === "string" ? c : c?.name || [c?.firstName, c?.lastName].filter(Boolean).join(" "))).filter(Boolean)
    : Array.isArray(obj.authors)
    ? obj.authors.map(String).filter(Boolean)
    : [];

  const title = String(obj.title || obj.seedTitle || "").trim();
  const year = obj.year !== undefined && obj.year !== null ? String(obj.year) : "";
  const venue = String(obj.publicationTitle || obj.venue || obj.journal || "").trim();
  const citekey = String(obj.citationKey || obj.citekey || "").trim();
  const doi = String(obj.DOI || obj.doi || "").trim();
  const score =
    typeof obj.semanticScore === "number"
      ? obj.semanticScore
      : typeof obj.similarity === "number"
      ? obj.similarity
      : typeof obj.score === "number"
      ? obj.score
      : null;
  const passage = String(obj.matchedPassage || obj.snippet || obj.abstract || "").trim().slice(0, 320);

  return {
    itemKey,
    title,
    creators: creators.slice(0, 6),
    year,
    venue,
    citekey,
    doi,
    score,
    passage,
    action: fallbackAction,
  };
}

export function extractTouchedPapers(toolName, toolArgs, payload) {
  const action = actionBadgeForTool(toolName);
  const found = [];
  const seen = new Set();

  const pushCandidate = (obj) => {
    const p = normalizePaperCandidate(obj, action);
    if (!p || seen.has(p.itemKey)) return;
    seen.add(p.itemKey);
    found.push(p);
  };

  if (payload && typeof payload === "object") {
    for (const listKey of ["results", "items", "similar", "entries"]) {
      if (Array.isArray(payload[listKey])) {
        for (const entry of payload[listKey].slice(0, 40)) {
          pushCandidate(entry);
        }
      }
    }
    if (payload.item && typeof payload.item === "object") {
      pushCandidate(payload.item);
    }
    if (payload.itemKey || payload.seedItemKey) {
      pushCandidate(payload);
    }
  }

  if (found.length === 0 && toolArgs && typeof toolArgs === "object") {
    if (typeof toolArgs.itemKey === "string" && toolArgs.itemKey.trim()) {
      pushCandidate({ itemKey: toolArgs.itemKey.trim(), title: "" });
    }
    if (Array.isArray(toolArgs.itemKeys)) {
      for (const k of toolArgs.itemKeys.slice(0, 20)) {
        if (typeof k === "string" && k.trim()) pushCandidate({ itemKey: k.trim(), title: "" });
      }
    }
  }

  return found;
}

export function summarizeToolCall(toolName, toolArgs, payload, touchedCount) {
  const args = toolArgs && typeof toolArgs === "object" ? toolArgs : {};
  if (typeof args.query === "string" && args.query.trim()) {
    const q = args.query.trim().slice(0, 90);
    return `"${q}" → ${touchedCount} papers`;
  }
  if (toolName === "zotweave_read_content") {
    const pageInfo =
      args.pageStart || args.pageEnd
        ? ` p.${args.pageStart || 1}-${args.pageEnd || "end"}`
        : payload?.pageRange
        ? ` p.${payload.pageRange}`
        : "";
    const title = payload?.title ? ` · ${String(payload.title).slice(0, 60)}` : "";
    return `${args.itemKey || payload?.itemKey || ""}${pageInfo}${title}`.trim();
  }
  if (toolName === "zotweave_get_annotations") {
    const count = payload?.count ?? payload?.total ?? 0;
    const title = payload?.title ? ` · ${String(payload.title).slice(0, 56)}` : "";
    return `${count} highlights${title}`;
  }
  if (toolName === "zotweave_export_citation") {
    const fmt = args.format || "bibtex";
    const cnt = Array.isArray(args.itemKeys) ? args.itemKeys.length : touchedCount || 1;
    return `Export ${cnt} citation(s) (${fmt})`;
  }
  if (toolName === "zotweave_add_by_identifier") {
    return `Add ${args.identifier || "identifier"}`;
  }
  if (toolName === "zotweave_upsert_note") {
    return `Note on ${args.parentItemKey || args.itemKey || "item"}`;
  }
  if (toolName === "zotweave_manage_index") {
    return `Index action: ${args.action || "build"}`;
  }
  if (args.itemKey) {
    const title = payload?.title ? ` · ${String(payload.title).slice(0, 60)}` : "";
    return `${args.itemKey}${title}`;
  }
  return touchedCount > 0 ? `${touchedCount} item(s)` : toolName.replace(/^zotweave_/, "");
}

function defaultState() {
  return {
    version: 1,
    activeProject: "Default",
    activeCollectionKey: "",
    projects: {
      Default: { name: "Default", collectionKey: "", updatedAt: Date.now() },
    },
    papers: {},
  };
}

export class ActivityStore {
  constructor(dataDir) {
    this.dataDir = dataDir || path.join(os.homedir(), ".gemini", "antigravity", "plugin_data", "zotweave");
    this.eventsPath = path.join(this.dataDir, "events.jsonl");
    this.statePath = path.join(this.dataDir, "state.json");
    this.sessionId = `sess_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    this.sessionStartedAt = Date.now();
    this.ensureDir();
  }

  ensureDir() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
    } catch {
      // Ignore
    }
  }

  readState() {
    try {
      if (fs.existsSync(this.statePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.statePath, "utf8"));
        if (parsed && typeof parsed === "object") {
          return {
            ...defaultState(),
            ...parsed,
            projects: parsed.projects && typeof parsed.projects === "object" ? parsed.projects : defaultState().projects,
            papers: parsed.papers && typeof parsed.papers === "object" ? parsed.papers : {},
          };
        }
      }
    } catch {
      // Fall back to default state
    }
    return defaultState();
  }

  writeState(state) {
    try {
      this.ensureDir();
      // Cap papers map by most recently touched
      const entries = Object.entries(state.papers || {});
      if (entries.length > MAX_PAPERS) {
        entries.sort((a, b) => (b[1]?.lastSeenAt || 0) - (a[1]?.lastSeenAt || 0));
        state.papers = Object.fromEntries(entries.slice(0, MAX_PAPERS));
      }
      const tmp = `${this.statePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
      fs.renameSync(tmp, this.statePath);
    } catch {
      // Ignore non-fatal telemetry write errors
    }
  }

  readEvents() {
    try {
      if (!fs.existsSync(this.eventsPath)) return [];
      const lines = fs.readFileSync(this.eventsPath, "utf8").split("\n").filter(Boolean);
      const out = [];
      for (const line of lines.slice(-MAX_EVENTS)) {
        try {
          out.push(JSON.parse(line));
        } catch {
          // Skip malformed line
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  appendEvent(evt) {
    try {
      this.ensureDir();
      fs.appendFileSync(this.eventsPath, JSON.stringify(evt) + "\n", "utf8");
      // Periodically trim JSONL if it grows beyond 2x MAX_EVENTS
      const stat = fs.statSync(this.eventsPath);
      if (stat.size > 512 * 1024) {
        const kept = this.readEvents().slice(-MAX_EVENTS);
        const tmp = `${this.eventsPath}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, kept.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");
        fs.renameSync(tmp, this.eventsPath);
      }
    } catch {
      // Ignore
    }
  }

  setProject(projectName, collectionKey = "") {
    const state = this.readState();
    const cleanName = String(projectName || "Default").trim().slice(0, 64) || "Default";
    const cleanCol = String(collectionKey || "").trim();
    state.activeProject = cleanName;
    state.activeCollectionKey = cleanCol;
    state.projects[cleanName] = {
      name: cleanName,
      collectionKey: cleanCol,
      updatedAt: Date.now(),
    };
    this.writeState(state);
    return state;
  }

  clearAll() {
    try {
      if (fs.existsSync(this.eventsPath)) fs.rmSync(this.eventsPath, { force: true });
    } catch {
      // Ignore
    }
    const prev = this.readState();
    const fresh = defaultState();
    fresh.activeProject = prev.activeProject || "Default";
    fresh.activeCollectionKey = prev.activeCollectionKey || "";
    fresh.projects = prev.projects || fresh.projects;
    this.writeState(fresh);
  }

  recordToolCall({ toolName, toolArgs, result, durationMs, isError, source = "agent" }) {
    const now = Date.now();
    const state = this.readState();
    const project = state.activeProject || "Default";
    const payload = parseToolPayload(result);
    const touched = isError ? [] : extractTouchedPapers(toolName, toolArgs, payload);
    const category = classifyToolCategory(toolName);
    const summary = isError
      ? `Error: ${String(result?.content?.[0]?.text || "Tool failed").slice(0, 120)}`
      : summarizeToolCall(toolName, toolArgs, payload, touched.length);

    for (const p of touched) {
      const prev = state.papers[p.itemKey];
      const actions = new Set(Array.isArray(prev?.actions) ? prev.actions : []);
      actions.add(p.action);
      const projects = new Set(Array.isArray(prev?.projects) ? prev.projects : []);
      projects.add(project);
      const sessions = new Set(Array.isArray(prev?.sessions) ? prev.sessions : []);
      sessions.add(this.sessionId);

      state.papers[p.itemKey] = {
        itemKey: p.itemKey,
        title: p.title || prev?.title || `(Item ${p.itemKey})`,
        creators: p.creators.length ? p.creators : prev?.creators || [],
        year: p.year || prev?.year || "",
        venue: p.venue || prev?.venue || "",
        citekey: p.citekey || prev?.citekey || "",
        doi: p.doi || prev?.doi || "",
        lastScore: p.score !== null ? p.score : prev?.lastScore ?? null,
        lastPassage: p.passage || prev?.lastPassage || "",
        actions: Array.from(actions),
        projects: Array.from(projects),
        sessions: Array.from(sessions).slice(-20),
        touchCount: (prev?.touchCount || 0) + 1,
        firstSeenAt: prev?.firstSeenAt || now,
        lastSeenAt: now,
      };
    }

    if (touched.length > 0) {
      this.writeState(state);
    }

    const evt = {
      id: `ev_${now.toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
      ts: now,
      sessionId: this.sessionId,
      project,
      source,
      tool: toolName,
      category,
      query: typeof toolArgs?.query === "string" ? toolArgs.query.slice(0, 140) : null,
      collectionKey: typeof toolArgs?.collectionKey === "string" ? toolArgs.collectionKey : null,
      itemKeys: touched.map((p) => p.itemKey).slice(0, 25),
      touchedCount: touched.length,
      durationMs: Math.max(0, Math.round(durationMs || 0)),
      isError: Boolean(isError),
      summary,
    };
    this.appendEvent(evt);
    return evt;
  }

  getSnapshot({ scope = "all", project = "" } = {}) {
    const state = this.readState();
    const allEvents = this.readEvents();
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;

    const filterProject = String(project || "").trim();
    const matchEvent = (ev) => {
      if (filterProject && ev.project !== filterProject) return false;
      if (scope === "session" && ev.sessionId !== this.sessionId) return false;
      if (scope === "today" && ev.ts < dayAgo) return false;
      return true;
    };

    const filteredEvents = allEvents.filter(matchEvent).reverse(); // newest first
    const scopedKeys = new Set();
    for (const ev of filteredEvents) {
      for (const k of ev.itemKeys || []) scopedKeys.add(k);
    }

    const allPapers = Object.values(state.papers || {});
    const filteredPapers = allPapers
      .filter((p) => {
        if (filterProject && !(p.projects || []).includes(filterProject)) return false;
        if (scope === "session") return (p.sessions || []).includes(this.sessionId) || scopedKeys.has(p.itemKey);
        if (scope === "today") return (p.lastSeenAt || 0) >= dayAgo || scopedKeys.has(p.itemKey);
        return true;
      })
      .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));

    let totalCalls = filteredEvents.length;
    let searchCalls = 0;
    let semanticCalls = 0;
    let readCalls = 0;
    let citeCalls = 0;
    let writeCalls = 0;
    let errorCalls = 0;
    let durationSum = 0;

    for (const ev of filteredEvents) {
      durationSum += ev.durationMs || 0;
      if (ev.isError) errorCalls += 1;
      if (ev.category === "search") {
        searchCalls += 1;
        if (ev.tool === "zotweave_semantic_search" || ev.tool === "zotweave_find_similar") {
          semanticCalls += 1;
        }
      } else if (ev.category === "read") readCalls += 1;
      else if (ev.category === "cite") citeCalls += 1;
      else if (ev.category === "write") writeCalls += 1;
    }

    return {
      sessionId: this.sessionId,
      sessionStartedAt: this.sessionStartedAt,
      activeProject: state.activeProject || "Default",
      activeCollectionKey: state.activeCollectionKey || "",
      projects: Object.values(state.projects || {}).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
      stats: {
        totalCalls,
        searchCalls,
        semanticCalls,
        readCalls,
        citeCalls,
        writeCalls,
        errorCalls,
        uniquePapers: filteredPapers.length,
        avgLatencyMs: totalCalls > 0 ? Math.round(durationSum / totalCalls) : 0,
      },
      papers: filteredPapers.slice(0, 120),
      events: filteredEvents.slice(0, 120),
    };
  }
}
