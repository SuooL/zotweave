# ZotWeave for Antigravity

Weave your local **Zotero 7–10** library directly into Antigravity — 100% local, zero cloud lock-in, powered by a unified Zotero Streamable HTTP MCP plugin (`127.0.0.1:23121`), a zero-dependency Stdio↔HTTP bridge, and the interactive **ZotWeave Live** MCP App.

## What This Plugin Provides

- **ZotWeave Live MCP App (`zotweave_live` — Side Pane & Global Sidebar)**:
  - Interactive live dashboard showing unique papers retrieved/read in the current project or session, real-time MCP tool activity timeline, interactive Zotero search (Hybrid RRF / Int8 Semantic / FTS5 / Metadata), paper inspector (abstract, main & supplementary PDFs, verbatim highlights, BibTeX), one-click **Open in Zotero**, **Attach to Chat**, **Ask Agent to Read**, and semantic index health/controls.
- **MCP Server (`zotweave_zotweave` — 23 Tools)**:
  - **Browse**: `zotweave_list_libraries`, `zotweave_list_collections`, `zotweave_get_collection_items`, `zotweave_list_tags`
  - **Fast Search**: `zotweave_search`, `zotweave_search_fulltext`, `zotweave_search_annotations`
  - **Local Int8 Semantic Search & Index**: `zotweave_semantic_search`, `zotweave_find_similar`, `zotweave_semantic_status`, `zotweave_manage_index`
  - **Deep Read**: `zotweave_get_item`, `zotweave_read_content`, `zotweave_get_annotations`
  - **Citations**: `zotweave_export_citation`, `zotweave_list_citation_styles`
  - **Safe Writes**: `zotweave_add_by_identifier`, `zotweave_create_item`, `zotweave_update_item`, `zotweave_manage_tags`, `zotweave_upsert_note`, `zotweave_manage_collection`, `zotweave_trash_items` (off by default; recoverable Trash only)
- **Skill (`zotweave`)** & **Safety Rules (`rules/AGENTS.md`)**: Token-efficient search → paged reading → verbatim highlight citation → confirmation before bulk mutations or trashing.

## Prerequisites

1. **Zotero 7–10 Desktop** running with the **ZotWeave `.xpi`** plugin installed (`http://127.0.0.1:23121/mcp`).
2. **Node.js ≥ 18** (for the zero-dependency Stdio bridge and ZotWeave Live UI).

## Installation

### Option A — Automated Installer (Recommended)

```bash
git clone https://github.com/SuooL/zotweave.git
cd zotweave
node scripts/install.mjs --target antigravity
```

### Option B — Manual Installation (No `git clone`)

1. Download `zotweave-antigravity.zip` (or `zotweave-antigravity-0.0.3.zip`) from [GitHub Releases](https://github.com/SuooL/zotweave/releases).
2. Extract it into:
   - **macOS / Linux**: `~/.gemini/config/plugins/zotweave/`
   - **Windows**: `%USERPROFILE%\.gemini\config\plugins\zotweave\`
3. Check `mcp_config.json` inside that folder:
   - On **Apple Silicon macOS**, if Antigravity GUI reports `spawn node ENOENT`, replace `"command": "node"` with `"/opt/homebrew/bin/node"`.
   - For **remote LAN Zotero** or **Bearer token** auth, edit `"ZOTWEAVE_URL"` and add `"ZOTWEAVE_TOKEN"` under `"env"`.
   - For **Direct Streamable HTTP** (no bridge, no ZotWeave Live UI), replace the server config with `{ "url": "http://127.0.0.1:23121/mcp" }`.

Antigravity auto-discovers `~/.gemini/config/plugins/zotweave/` with no restart required:
- Open **`ZotWeave Live`** from the **Left Sidebar** or **`+` → `ZotWeave Live`** in any conversation.
- Manage the plugin under **Customizations → Plugins → Installed → `ZotWeave`**.

## Upgrade & Uninstall

- **Upgrade**: Re-run `node scripts/install.mjs --target antigravity` (or unzip the newer release over `~/.gemini/config/plugins/zotweave/`).
- **Uninstall**: Run `node scripts/install.mjs --target antigravity --uninstall` or delete `~/.gemini/config/plugins/zotweave/`.

## Documentation & Links

- Repository & Releases: https://github.com/SuooL/zotweave
- Full User & Manual Setup Guide: `docs/user-guide.md` (EN) / `docs/user-guide.zh-CN.md` (中文)
