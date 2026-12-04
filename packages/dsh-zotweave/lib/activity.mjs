/**
 * Zero-dependency in-memory session telemetry & MCP payload helpers for dsh-zotweave.
 */

export function extractMcpText(result) {
  if (!result) return "";
  if (Array.isArray(result.content)) {
    return result.content
      .map((c) => (c && typeof c.text === "string" ? c.text : JSON.stringify(c)))
      .join("\n");
  }
  return typeof result === "string" ? result : JSON.stringify(result, null, 2);
}

export function parseToolPayload(result) {
  if (!result) return null;
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent;
  }
  const text = extractMcpText(result).trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function classifyTool(toolName) {
  if (toolName === "zotweave_semantic_search" || toolName === "zotweave_find_similar") return "semantic";
  if (toolName.includes("search")) return "search";
  if (toolName === "zotweave_get_item" || toolName === "zotweave_read_content" || toolName === "zotweave_get_annotations") {
    return "read";
  }
  if (toolName === "zotweave_export_citation" || toolName === "zotweave_list_citation_styles") return "cite";
  if (
    toolName === "zotweave_add_by_identifier" ||
    toolName === "zotweave_create_item" ||
    toolName === "zotweave_update_item" ||
    toolName === "zotweave_manage_tags" ||
    toolName === "zotweave_upsert_note" ||
    toolName === "zotweave_manage_collection" ||
    toolName === "zotweave_manage_index" ||
    toolName === "zotweave_trash_items"
  ) {
    return "write";
  }
  return "library";
}

function extractItemKeys(toolArgs, parsed) {
  const keys = new Set();
  if (toolArgs && typeof toolArgs === "object") {
    if (typeof toolArgs.itemKey === "string" && toolArgs.itemKey.trim()) keys.add(toolArgs.itemKey.trim());
    if (typeof toolArgs.parentItemKey === "string" && toolArgs.parentItemKey.trim()) keys.add(toolArgs.parentItemKey.trim());
    if (Array.isArray(toolArgs.itemKeys)) {
      for (const k of toolArgs.itemKeys) {
        if (typeof k === "string" && k.trim()) keys.add(k.trim());
      }
    }
  }
  if (parsed && typeof parsed === "object") {
    if (typeof parsed.itemKey === "string" && parsed.itemKey.trim()) keys.add(parsed.itemKey.trim());
    if (typeof parsed.key === "string" && parsed.key.trim()) keys.add(parsed.key.trim());
    const lists = [parsed.results, parsed.items, parsed.similar, parsed.annotations];
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const row of list) {
        const k = row?.itemKey || row?.parentItemKey || row?.key;
        if (typeof k === "string" && k.trim()) keys.add(k.trim());
      }
    }
  }
  return [...keys];
}

function summarizeArgs(toolArgs) {
  if (!toolArgs || typeof toolArgs !== "object") return "";
  if (typeof toolArgs.query === "string" && toolArgs.query.trim()) {
    return `"${toolArgs.query.trim().slice(0, 64)}"`;
  }
  if (typeof toolArgs.itemKey === "string" && toolArgs.itemKey.trim()) {
    return toolArgs.itemKey.trim();
  }
  if (Array.isArray(toolArgs.itemKeys) && toolArgs.itemKeys.length > 0) {
    return toolArgs.itemKeys.slice(0, 3).join(", ") + (toolArgs.itemKeys.length > 3 ? ` +${toolArgs.itemKeys.length - 3}` : "");
  }
  if (Array.isArray(toolArgs.identifiers) && toolArgs.identifiers.length > 0) {
    return toolArgs.identifiers.slice(0, 2).join(", ");
  }
  if (typeof toolArgs.action === "string") {
    return toolArgs.action;
  }
  return "";
}

export function createDshActivityTracker(maxEvents = 30) {
  let startedAt = Date.now();
  let totalCalls = 0;
  let errorCalls = 0;
  let totalLatencyMs = 0;
  const counts = { library: 0, search: 0, semantic: 0, read: 0, cite: 0, write: 0 };
  const touchedPapers = new Set();
  const events = [];

  function record({ toolName, toolArgs, result, durationMs = 0, isError = false, source = "agent", errorMessage = "" }) {
    const category = classifyTool(toolName);
    totalCalls += 1;
    if (isError) errorCalls += 1;
    totalLatencyMs += Math.max(0, Number(durationMs) || 0);
    counts[category] = (counts[category] || 0) + 1;

    const parsed = parseToolPayload(result);
    const keys = extractItemKeys(toolArgs, parsed);
    for (const k of keys) touchedPapers.add(k);

    events.unshift({
      id: `${Date.now()}-${totalCalls}`,
      ts: Date.now(),
      toolName,
      category,
      source,
      durationMs: Math.round(Number(durationMs) || 0),
      isError: Boolean(isError),
      summary: summarizeArgs(toolArgs),
      paperCount: keys.length,
      errorMessage: isError ? String(errorMessage || "").slice(0, 160) : "",
    });
    if (events.length > maxEvents) events.length = maxEvents;
  }

  function clear() {
    startedAt = Date.now();
    totalCalls = 0;
    errorCalls = 0;
    totalLatencyMs = 0;
    for (const k of Object.keys(counts)) counts[k] = 0;
    touchedPapers.clear();
    events.length = 0;
  }

  function snapshot() {
    return {
      startedAt,
      totalCalls,
      errorCalls,
      uniquePapers: touchedPapers.size,
      avgLatencyMs: totalCalls > 0 ? Math.round(totalLatencyMs / totalCalls) : 0,
      counts: { ...counts },
      recentEvents: events.slice(0, 15),
    };
  }

  return { record, clear, snapshot };
}
