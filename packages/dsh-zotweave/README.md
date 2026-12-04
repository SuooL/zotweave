# dsh-zotweave

Native **DeepSeek Harness (`dsh`)** bundle plugin for [ZotWeave](https://github.com/SuooL/zotweave) — connects DeepSeek Harness (`desktop`, `web`, `headless`, `tui`) directly to your local **Zotero 7–10** library via ZotWeave's Streamable HTTP MCP endpoint (`http://127.0.0.1:23121/mcp`).

## Features

- **23 Native DSH Tools (`zotweave_*`)**: Metadata search, Zotero FTS5 full-text search, local Int8 semantic & hybrid RRF search, paged PDF reader, PDF highlight/annotation search, Better BibTeX / CSL citation export, DOI/arXiv/PMID/ISBN import, Markdown note writing, and collection/tag organization — zero bridge subprocess required.
- **Native DSH Plugin Card (`desktop` & `web`)**:
  - Live Zotero connection status, version, active tool count, and local Int8 semantic vector index metrics (`indexedItems`, Int8 vectors, DB size, embedding model) with build/retry/pause/resume controls.
  - Live session usage telemetry (tool call count, unique papers touched, average latency, and recent tool activity feed).
  - Interactive quick search (Hybrid RRF / Semantic / FTS5 / Metadata) with one-click **Copy Key** & **Copy BibTeX**.
  - Hot-reloading settings (`endpoint`, `mode`, `token`, and 7 tool-group toggles) persisted cleanly in your DSH profile's `cordis.patch.yml` — no DSH restart needed.
- **Headless & TUI Compatible**: Automatically skips GUI/RPC routes in `headless` or `tui` profiles while keeping all tools and system prompt guidance active.

## Prerequisites

1. Install and enable the **ZotWeave Zotero Plugin** (`zotweave-*.xpi`) in Zotero 7–10.
2. Confirm Zotero is open and listening on `http://127.0.0.1:23121/mcp` (`curl --noproxy '*' http://127.0.0.1:23121/health`).

## Installation

### Option A — One-Line Remote Install from GitHub Releases (Recommended)

```bash
# macOS / Linux (pick the profile(s) you use)
dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
dsh plugin --profile web add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
dsh plugin --profile headless add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
```

**Windows PowerShell** (using DSH Desktop's bundled CLI):

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
```

Restart DeepSeek Harness and toggle **`ZotWeave`** ON in the **Plugins** page.

### Option B — Local Repository Installer (Installs & Auto-Enables)

```bash
node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless
```

### Option C — Manual / Offline Installation

1. Install a downloaded `.tgz` (or local `packages/dsh-zotweave` path):
   ```bash
   dsh plugin --profile desktop add /path/to/dsh-zotweave-0.0.3.tgz
   ```
2. Enable the bundle in `~/.dsh/profiles/<profile>/package.json` by adding `"dsh-zotweave"` to `dsh.profile.bundles`:
   ```json
   {
     "dsh": {
       "profile": {
         "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-zotweave"]
       }
     }
   }
   ```
3. Restart DeepSeek Harness.

## Manual Configuration (`cordis.patch.yml`)

All settings can be edited live inside DSH's **Plugins → ZotWeave** card, or manually in `~/.dsh/profiles/<profile>/cordis.patch.yml` (do **not** wrap in `- insert:` — the bundle already inserts `id: zotweave`):

```yaml
- id: zotweave
  name: "dsh-zotweave"
  config:
    endpoint: "http://127.0.0.1:23121/mcp"
    mode: "readwrite" # or "readonly"
    token: ""
    timeoutMs: 30000
    enableLibrary: true
    enableSearch: true
    enableRead: true
    enableCitation: true
    enableSemantic: true
    enableWrite: true
    enableTrash: false
```

## Upgrade & Uninstall

```bash
# Upgrade
dsh plugin --profile desktop remove dsh-zotweave
dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz

# Uninstall
dsh plugin --profile desktop remove dsh-zotweave
```

## License

MIT
