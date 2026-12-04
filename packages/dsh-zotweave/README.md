# dsh-zotweave

Native **DeepSeek Harness (`dsh`)** plugin for [ZotWeave](https://github.com/SuooL/zotweave) — connects DeepSeek Harness (`desktop`, `web`, `headless`, `tui`) directly to your local **Zotero 7–10** library via ZotWeave's Streamable HTTP MCP endpoint (`http://127.0.0.1:23121/mcp`).

## Features

- **23 Native DSH Tools (`zotweave_*`)**: Metadata search, Zotero FTS5 full-text search, local Int8 semantic & hybrid RRF search, paged PDF reader, PDF highlight/annotation search, Better BibTeX / CSL citation export, DOI/arXiv/PMID/ISBN import, Markdown note writing, and collection/tag organization.
- **Native DSH Plugin Card** (`desktop` & `web`):
  - Live Zotero connection status, version, active tool count, and semantic vector index metrics (`indexedItems`, Int8 vectors, DB size, embedding model).
  - Live session usage telemetry (tool call count, unique papers touched, average latency, and recent tool activity feed).
  - Interactive quick search (Hybrid RRF / Semantic / FTS5 / Metadata) with one-click itemKey & BibTeX copy.
  - Hot-reloading settings (`endpoint`, `mode`, `token`, and tool-group toggles) persisted cleanly in your DSH profile's `cordis.patch.yml` — no DSH restart needed.
- **Headless & TUI Compatible**: Automatically skips GUI/RPC routes in `headless` or `tui` profiles while keeping all tools and system prompt guidance active.

## Prerequisites

1. Install and enable the **ZotWeave Zotero Plugin** (`zotweave-*.xpi`) in Zotero 7–10.
2. Verify Zotero is running with ZotWeave listening on `http://127.0.0.1:23121/mcp`.

## Installation

### From GitHub Release Tarball (Recommended)

```bash
# DeepSeek Harness Desktop
dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz

# DeepSeek Harness Web
dsh plugin --profile web add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz

# DeepSeek Harness Headless CLI
dsh plugin --profile headless add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
```

Then restart DeepSeek Harness and enable **ZotWeave** in the **Plugins** page (or append `"dsh-zotweave"` to `dsh.profile.bundles` in `~/.dsh/profiles/<profile>/package.json`).

### From Local ZotWeave Repository

```bash
node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless
```

### Uninstall

```bash
dsh plugin --profile desktop remove dsh-zotweave
```

## Configuration

All settings can be adjusted live inside DSH's **Plugins → ZotWeave** card or in `~/.dsh/profiles/<profile>/cordis.patch.yml`:

```yaml
- id: zotweave
  name: dsh-zotweave
  config:
    endpoint: "http://127.0.0.1:23121/mcp"
    mode: "readwrite" # or "readonly"
    token: ""
    enableTrash: false
```

## License

MIT
