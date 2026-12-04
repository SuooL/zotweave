import { useEffect, useState } from "react";
import { Button, StateDot, Switch, Tag, writeClipboard } from "@deepseek-ai/dsh-client-ui-primitives";

const GROUP_ROWS = [
  { field: "enableLibrary", labelKey: "groupLibrary", defaultVal: true },
  { field: "enableSearch", labelKey: "groupSearch", defaultVal: true },
  { field: "enableRead", labelKey: "groupRead", defaultVal: true },
  { field: "enableCitation", labelKey: "groupCitation", defaultVal: true },
  { field: "enableSemantic", labelKey: "groupSemantic", defaultVal: true },
  { field: "enableWrite", labelKey: "groupWrite", defaultVal: true },
  { field: "enableTrash", labelKey: "groupTrash", defaultVal: false },
];

function formatAuthors(item) {
  if (typeof item?.authors === "string" && item.authors.trim()) return item.authors;
  if (Array.isArray(item?.creators) && item.creators.length > 0) {
    return item.creators
      .slice(0, 3)
      .map((c) => (typeof c === "string" ? c : c?.lastName || c?.name || ""))
      .filter(Boolean)
      .join(", ");
  }
  return "";
}

function formatSnippet(item) {
  if (typeof item?.snippet === "string" && item.snippet.trim()) return item.snippet.trim();
  if (Array.isArray(item?.snippets) && item.snippets.length > 0) {
    const first = item.snippets[0];
    return typeof first === "string" ? first : String(first?.text || "");
  }
  if (typeof item?.matchedChunk === "string" && item.matchedChunk.trim()) {
    return item.matchedChunk.trim().slice(0, 220);
  }
  return "";
}

export function ZotWeaveCard(props) {
  const { t } = props;
  const view = props.useView((s) => s);
  const status = view.status;
  const cfg = status?.config || {};
  const settingsVal = view.settingsValue || {};

  const effectiveEndpoint = settingsVal.endpoint || cfg.endpoint || "http://127.0.0.1:23121/mcp";
  const effectiveMode = settingsVal.mode || cfg.mode || "readwrite";

  const [endpointDraft, setEndpointDraft] = useState(effectiveEndpoint);
  const [modeDraft, setModeDraft] = useState(effectiveMode);
  const [tokenDraft, setTokenDraft] = useState(settingsVal.token || "");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMode, setSearchMode] = useState("hybrid");
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    setEndpointDraft(effectiveEndpoint);
  }, [effectiveEndpoint]);

  useEffect(() => {
    setModeDraft(effectiveMode);
  }, [effectiveMode]);

  const zoteroOnline = Boolean(status?.zoteroOnline);
  const health = status?.health || null;
  const semantic = status?.semanticStatus || null;
  const indexStats = semantic?.index || null;
  const indexJob = semantic?.job || null;
  const activity = status?.activity || {
    totalCalls: 0,
    errorCalls: 0,
    uniquePapers: 0,
    avgLatencyMs: 0,
    recentEvents: [],
  };

  const canEdit = view.writable && view.settingsStatus === "ready" && !view.busy;
  const isJobRunning = indexJob?.state === "running";
  const isJobPaused = indexJob?.state === "paused";

  async function copyText(id, text) {
    if (!text) return;
    const ok = await writeClipboard(text);
    if (!ok) return;
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1800);
  }

  async function handleCopyBibtex(itemKey) {
    try {
      const bib = await props.exportBibtex(itemKey);
      if (bib) await copyText(`bib:${itemKey}`, bib);
    } catch {
      // Ignore clipboard/export error
    }
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    if (!searchQuery.trim() || view.search.busy) return;
    void props.runSearch(searchQuery, searchMode);
  }

  function isGroupOn(field, defaultVal) {
    if (typeof settingsVal[field] === "boolean") return settingsVal[field];
    if (typeof cfg[field] === "boolean") return cfg[field];
    return defaultVal;
  }

  return (
    <div className="dsh-zotweave-root" aria-busy={view.busy}>
      {/* Card 1: Status, KPIs & Semantic Index */}
      <section className="dsh-zotweave-card">
        <div className="dsh-zotweave-header">
          <div className="dsh-zotweave-headerTitle">
            <StateDot state={status === null ? "idle" : zoteroOnline ? "done" : "error"} />
            <h3 className="dsh-zotweave-title">{t("title")}</h3>
            <Tag tone={status === null ? "neutral" : zoteroOnline ? "success" : "danger"}>
              {status === null ? t("loading") : zoteroOnline ? t("online") : t("offline")}
            </Tag>
            {status !== null && (
              <Tag tone="outline">
                {`${status.activeToolCount || 0} ${t("toolsBadge")}`}
              </Tag>
            )}
            <Tag tone={effectiveMode === "readonly" ? "warning" : "neutral"}>
              {effectiveMode === "readonly" ? t("readonlyBadge") : t("readwriteBadge")}
            </Tag>
          </div>
          <div className="dsh-zotweave-controls">
            <Button variant="outline" size="sm" disabled={view.busy} onClick={() => props.refresh()}>
              {t("refresh")}
            </Button>
          </div>
        </div>

        <p className="dsh-zotweave-desc">{t("description")}</p>

        {status !== null && !zoteroOnline && (
          <p className="dsh-zotweave-banner" data-tone="error" role="alert">
            {status.offlineError || t("offlineHint")}
          </p>
        )}

        {view.error !== undefined && (
          <p className="dsh-zotweave-banner" data-tone="error" role="alert">
            {`${t("operationFailed")}${view.error}`}
          </p>
        )}

        {view.notice === "saved" && (
          <p className="dsh-zotweave-banner" data-tone="success" role="status">
            {t("savedNotice")}
          </p>
        )}

        <div className="dsh-zotweave-kpis">
          <div className="dsh-zotweave-kpi">
            <span className="dsh-zotweave-kpiLabel">{t("kpiCalls")}</span>
            <span className="dsh-zotweave-kpiValue">{activity.totalCalls}</span>
            <span className="dsh-zotweave-kpiSub">
              {`${t("kpiAvgLatency")} ${activity.avgLatencyMs} ms`}
            </span>
          </div>
          <div className="dsh-zotweave-kpi">
            <span className="dsh-zotweave-kpiLabel">{t("kpiPapers")}</span>
            <span className="dsh-zotweave-kpiValue">{activity.uniquePapers}</span>
            <span className="dsh-zotweave-kpiSub">
              {health ? `Zotero ${health.zoteroVersion || ""}` : "—"}
            </span>
          </div>
          <div className="dsh-zotweave-kpi">
            <span className="dsh-zotweave-kpiLabel">{t("kpiIndexed")}</span>
            <span className="dsh-zotweave-kpiValue">
              {indexStats ? indexStats.indexedItems : "—"}
            </span>
            <span className="dsh-zotweave-kpiSub">
              {indexStats ? `${indexStats.totalVectors} ${t("kpiVectors")}` : "—"}
            </span>
          </div>
          <div className="dsh-zotweave-kpi">
            <span className="dsh-zotweave-kpiLabel">{t("kpiVectorDb")}</span>
            <span className="dsh-zotweave-kpiValue">
              {indexStats ? `${indexStats.dbSizeMB} MB` : "—"}
            </span>
            <span className="dsh-zotweave-kpiSub">
              {semantic?.config?.model || "—"}
            </span>
          </div>
        </div>

        {zoteroOnline && (
          <div className="dsh-zotweave-semanticRow">
            <div className="dsh-zotweave-headerTitle">
              <span className="dsh-zotweave-fieldLabel">{t("semanticTitle")}</span>
              {health?.semanticEnabled ? (
                <Tag tone={isJobRunning ? "warning" : "success"}>
                  {isJobRunning
                    ? `${t("semanticRunning")} ${indexJob?.processed || 0}/${indexJob?.total || 0}`
                    : isJobPaused
                      ? t("semanticPaused")
                      : t("semanticIdle")}
                </Tag>
              ) : (
                <span className="dsh-zotweave-note">{t("semanticDisabled")}</span>
              )}
            </div>
            {health?.semanticEnabled && effectiveMode !== "readonly" && (
              <div className="dsh-zotweave-controls">
                {!isJobRunning && !isJobPaused && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={view.busy}
                      onClick={() => props.triggerIndex("build")}
                    >
                      {t("semanticBuild")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={view.busy}
                      onClick={() => props.triggerIndex("retry_failed")}
                    >
                      {t("semanticRetry")}
                    </Button>
                  </>
                )}
                {isJobRunning && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={view.busy}
                    onClick={() => props.triggerIndex("pause")}
                  >
                    {t("semanticPause")}
                  </Button>
                )}
                {isJobPaused && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={view.busy}
                    onClick={() => props.triggerIndex("resume")}
                  >
                    {t("semanticResume")}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Card 2: Quick Library Search */}
      <section className="dsh-zotweave-card">
        <div className="dsh-zotweave-header">
          <h4 className="dsh-zotweave-subtitle">{t("searchTitle")}</h4>
          {view.search.ran && !view.search.busy && (
            <span className="dsh-zotweave-note">
              {`${view.search.results.length} · ${view.search.durationMs} ms`}
            </span>
          )}
        </div>
        <p className="dsh-zotweave-note">{t("searchSubtitle")}</p>

        <form className="dsh-zotweave-searchBar" onSubmit={handleSearchSubmit}>
          <select
            className="dsh-zotweave-select"
            value={searchMode}
            onChange={(e) => setSearchMode(e.target.value)}
            disabled={view.search.busy}
          >
            <option value="hybrid">{t("searchModeHybrid")}</option>
            <option value="semantic">{t("searchModeSemantic")}</option>
            <option value="fulltext">{t("searchModeFulltext")}</option>
            <option value="metadata">{t("searchModeMetadata")}</option>
          </select>
          <input
            type="text"
            className="dsh-zotweave-input dsh-zotweave-searchInput"
            placeholder={t("searchPlaceholder")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            disabled={view.search.busy || !zoteroOnline}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={view.search.busy || !zoteroOnline || !searchQuery.trim()}
            onClick={handleSearchSubmit}
          >
            {view.search.busy ? t("searching") : t("searchButton")}
          </Button>
        </form>

        {view.search.error && (
          <p className="dsh-zotweave-banner" data-tone="error" role="alert">
            {view.search.error}
          </p>
        )}

        {view.search.ran && !view.search.busy && !view.search.error && view.search.results.length === 0 && (
          <p className="dsh-zotweave-note">{t("searchEmpty")}</p>
        )}

        {view.search.results.length > 0 && (
          <ul className="dsh-zotweave-list">
            {view.search.results.map((item, idx) => {
              const key = item.itemKey || item.key || `row-${idx}`;
              const authors = formatAuthors(item);
              const year = item.year || (typeof item.date === "string" ? item.date.slice(0, 4) : "");
              const snippet = formatSnippet(item);
              const score = typeof item.score === "number" ? item.score.toFixed(2) : null;
              return (
                <li className="dsh-zotweave-listRow" key={key}>
                  <div className="dsh-zotweave-hitTop">
                    <span className="dsh-zotweave-hitTitle">{item.title || key}</span>
                    <div className="dsh-zotweave-controls">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => copyText(`key:${key}`, key)}
                      >
                        {copiedId === `key:${key}` ? t("copiedKey") : t("copyKey")}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleCopyBibtex(key)}
                      >
                        {copiedId === `bib:${key}` ? t("copiedBibtex") : t("copyBibtex")}
                      </Button>
                    </div>
                  </div>
                  <div className="dsh-zotweave-hitMeta">
                    <span className="dsh-zotweave-mono">{key}</span>
                    {year && <span>{`· ${year}`}</span>}
                    {authors && <span>{`· ${authors}`}</span>}
                    {score && <Tag tone="outline">{score}</Tag>}
                  </div>
                  {snippet && <p className="dsh-zotweave-hitSnippet">{snippet}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Card 3: Connection & Tool Groups Settings */}
      <section className="dsh-zotweave-card">
        <div className="dsh-zotweave-header">
          <h4 className="dsh-zotweave-subtitle">{t("settingsTitle")}</h4>
          <Button
            variant="outline"
            size="sm"
            disabled={!canEdit}
            onClick={() =>
              props.saveConnection({
                endpoint: endpointDraft,
                mode: modeDraft,
                token: tokenDraft,
              })
            }
          >
            {t("saveConnection")}
          </Button>
        </div>
        <p className="dsh-zotweave-note">{t("settingsSubtitle")}</p>

        {view.settingsStatus === "unavailable" && (
          <p className="dsh-zotweave-banner" data-tone="info" role="status">
            {t("settingsUnavailable")}
          </p>
        )}

        <div className="dsh-zotweave-formGrid">
          <label className="dsh-zotweave-field">
            <span className="dsh-zotweave-fieldLabel">{t("endpointLabel")}</span>
            <input
              type="text"
              className="dsh-zotweave-input dsh-zotweave-mono"
              value={endpointDraft}
              disabled={!canEdit}
              onChange={(e) => setEndpointDraft(e.target.value)}
            />
          </label>
          <label className="dsh-zotweave-field">
            <span className="dsh-zotweave-fieldLabel">{t("modeLabel")}</span>
            <select
              className="dsh-zotweave-select"
              value={modeDraft}
              disabled={!canEdit}
              onChange={(e) => setModeDraft(e.target.value)}
            >
              <option value="readwrite">{t("modeReadwrite")}</option>
              <option value="readonly">{t("modeReadonly")}</option>
            </select>
          </label>
          <label className="dsh-zotweave-field dsh-zotweave-fieldFull">
            <span className="dsh-zotweave-fieldLabel">{t("tokenLabel")}</span>
            <input
              type="password"
              className="dsh-zotweave-input dsh-zotweave-mono"
              placeholder={t("tokenPlaceholder")}
              value={tokenDraft}
              disabled={!canEdit}
              onChange={(e) => setTokenDraft(e.target.value)}
            />
          </label>
        </div>

        <span className="dsh-zotweave-fieldLabel">{t("groupsTitle")}</span>
        <div className="dsh-zotweave-list">
          {GROUP_ROWS.map((row) => (
            <div className="dsh-zotweave-toggleRow" key={row.field}>
              <span className="dsh-zotweave-toggleLabel">{t(row.labelKey)}</span>
              <Switch
                checked={isGroupOn(row.field, row.defaultVal)}
                disabled={!canEdit}
                label={t(row.labelKey)}
                onChange={(checked) => {
                  props.updateField(row.field, checked);
                }}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Card 4: Live Activity Feed */}
      <section className="dsh-zotweave-card">
        <div className="dsh-zotweave-header">
          <h4 className="dsh-zotweave-subtitle">{t("activityTitle")}</h4>
          {activity.recentEvents.length > 0 && (
            <Button variant="ghost" size="sm" disabled={view.busy} onClick={() => props.clearActivity()}>
              {t("activityClear")}
            </Button>
          )}
        </div>

        {activity.recentEvents.length === 0 ? (
          <p className="dsh-zotweave-note">{t("activityEmpty")}</p>
        ) : (
          <ul className="dsh-zotweave-list">
            {activity.recentEvents.slice(0, 10).map((ev) => (
              <li className="dsh-zotweave-eventRow" key={ev.id}>
                <div className="dsh-zotweave-headerTitle">
                  <StateDot state={ev.isError ? "error" : "done"} />
                  <span className="dsh-zotweave-mono">{ev.toolName}</span>
                  <Tag tone="outline">{ev.source === "ui" ? t("sourceUi") : t("sourceAgent")}</Tag>
                  {ev.summary && <span className="dsh-zotweave-note">{ev.summary}</span>}
                </div>
                <span className="dsh-zotweave-note">
                  {`${ev.durationMs} ms`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
