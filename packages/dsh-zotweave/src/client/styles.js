/**
 * Stylesheet for the dsh-zotweave native DSH settings card.
 * Uses DSH's shared --dsw-* design tokens so Web and Desktop (light & dark)
 * match native Settings cards seamlessly.
 */

const CSS = `
.dsh-zotweave-root {
  display: flex;
  flex-direction: column;
  gap: var(--dsw-space-3, 12px);
  width: 100%;
  max-width: 780px;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary);
}

.dsh-zotweave-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2));
  border-radius: var(--dsw-radius-xl, 12px);
  padding: 16px 18px;
  background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-3));
}

.dsh-zotweave-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
}

.dsh-zotweave-headerTitle {
  display: flex;
  min-width: 0;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.dsh-zotweave-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.dsh-zotweave-title {
  margin: 0;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}

.dsh-zotweave-subtitle {
  margin: 0;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}

.dsh-zotweave-desc {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}

.dsh-zotweave-note {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}

.dsh-zotweave-mono {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
}

.dsh-zotweave-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.dsh-zotweave-kpi {
  display: flex;
  flex-direction: column;
  gap: 3px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg, 10px);
  padding: 10px 12px;
  background: var(--dsw-alias-bg-layer-2);
}

.dsh-zotweave-kpiLabel {
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}

.dsh-zotweave-kpiValue {
  font-size: 17px;
  line-height: 22px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}

.dsh-zotweave-kpiSub {
  font-size: 11px;
  line-height: 15px;
  color: var(--dsw-alias-label-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-zotweave-semanticRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
}

.dsh-zotweave-banner {
  margin: 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md, 8px);
  padding: 9px 12px;
  font-size: 13px;
  line-height: 19px;
  overflow-wrap: anywhere;
}

.dsh-zotweave-banner[data-tone="error"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent);
  color: var(--dsw-alias-state-error-primary);
}

.dsh-zotweave-banner[data-tone="success"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, transparent);
  color: var(--dsw-alias-state-success-primary);
}

.dsh-zotweave-banner[data-tone="info"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 40%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent);
  color: var(--dsw-alias-label-secondary);
}

.dsh-zotweave-searchBar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dsh-zotweave-input,
.dsh-zotweave-select {
  box-sizing: border-box;
  height: 32px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md, 8px);
  padding: 0 10px;
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 20px;
  outline: none;
}

.dsh-zotweave-input:focus,
.dsh-zotweave-select:focus {
  border-color: var(--dsw-alias-state-business-primary);
}

.dsh-zotweave-searchInput {
  flex: 1;
  min-width: 200px;
}

.dsh-zotweave-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg, 10px);
  background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}

.dsh-zotweave-listRow {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 14px;
}

.dsh-zotweave-listRow + .dsh-zotweave-listRow {
  border-top: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
}

.dsh-zotweave-hitTop {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 12px;
}

.dsh-zotweave-hitTitle {
  font-size: 13px;
  line-height: 19px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}

.dsh-zotweave-hitMeta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-label-tertiary);
}

.dsh-zotweave-hitSnippet {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}

.dsh-zotweave-formGrid {
  display: grid;
  grid-template-columns: 1fr 180px;
  gap: 10px 12px;
}

.dsh-zotweave-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dsh-zotweave-fieldFull {
  grid-column: 1 / -1;
}

.dsh-zotweave-fieldLabel {
  font-size: 12px;
  line-height: 17px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary);
}

.dsh-zotweave-toggleRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 14px;
}

.dsh-zotweave-toggleRow + .dsh-zotweave-toggleRow {
  border-top: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
}

.dsh-zotweave-toggleLabel {
  font-size: 13px;
  line-height: 19px;
  color: var(--dsw-alias-label-primary);
}

.dsh-zotweave-eventRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding: 8px 14px;
  font-size: 12px;
  line-height: 18px;
}

.dsh-zotweave-eventRow + .dsh-zotweave-eventRow {
  border-top: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
}

@media (max-width: 680px) {
  .dsh-zotweave-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dsh-zotweave-formGrid {
    grid-template-columns: 1fr;
  }
}
`;

export function ensureStyles() {
  if (typeof document === "undefined") return () => {};
  const existing = document.querySelector('style[data-plugin="dsh-zotweave"]');
  if (existing !== null) {
    existing.textContent = CSS;
    return () => {};
  }
  const tag = document.createElement("style");
  tag.dataset.plugin = "dsh-zotweave";
  tag.textContent = CSS;
  document.head.appendChild(tag);
  return () => {
    tag.remove();
  };
}
