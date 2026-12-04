# ZotWeave

<p align="center">
  <img src="./shared/assets/logo.svg" alt="ZotWeave Logo" width="96" height="96" />
</p>

<p align="center">
  <strong>Weave your local Zotero library directly into every AI agent.</strong><br />
  English | <a href="./README.zh-CN.md">简体中文</a>
</p>

**ZotWeave** is a 100% self-contained, open-source full-stack suite that connects your local **Zotero 7–10** library to **Antigravity**, **DeepSeek Harness (`dsh`)**, **OpenAI Codex**, and **Claude Code / Desktop** with zero external cloud dependencies.

---

## Highlights

1. **One Unified Zotero 7–10 Plugin (`zotero-plugin/`)**
   - Lightweight `.xpi` hosting a strict **MCP Streamable HTTP (`2025-03-26`)** server inside Zotero (`127.0.0.1:23121` by default, optional `0.0.0.0` remote access with Bearer token enforcement).
   - **23 high-cohesion tools**: metadata & native **FTS5** full-text search, **Int8-quantized local semantic search**, page-range & cursor-paged PDF reading, PDF highlight extraction, native BibTeX/CSL citation export (with optional Better BibTeX enhancement), and safe library writes.
   - **Bilingual (EN/ZH) 5-tab Preferences UI**: Server & Remote, 5 Content/Token Budget Presets, Semantic & Embedding API, Index & Stats, and Live Multi-Client Config Snippets.

2. **Local Int8 Semantic Search & Hybrid RRF Engine**
   - **Universal Embedding API**: Works with ZotWeave's zero-download local Apple MPS/CUDA server (`scripts/local-embed-server.py`, port `11435`), Ollama (`/v1` or `/api`), LAN vLLM/Xinference, SiliconFlow, or OpenAI.
   - **Compact Local SQLite Index**: Stores 4× smaller binary **Int8 quantized** embeddings in your local Zotero Profile directory (never inside cloud-synced OneDrive/iCloud folders, avoiding database lockups).
   - **Paper-Aware Indexing**: Prioritizes metadata, child notes, and PDF highlights/annotations ahead of body text; strips trailing `References` lists while preserving post-reference `Methods`/`Appendix`; classifies and deduplicates multi-PDF items (main paper vs. Nature `MOESM`/`_ESM`, Science `_sm`, Cell/Elsevier `mmc`, JAMA `supp`, JCO `DS_`, etc.) with two-way budgeted chunking (`1200` chars / `150` overlap / `50` chunks default).
   - **Hybrid RRF + Auto-Sync**: Fuses semantic similarity with Zotero native FTS5 full-text hits via Reciprocal Rank Fusion and incrementally updates on item/note/highlight changes (3s debounce).

3. **Native Multi-Agent Adapters & ZotWeave Live UI (`plugins/` & `packages/`)**
   - **Antigravity (`plugins/antigravity/` + `packages/live-ui/`)**: Native plugin bundling the MCP bridge, `SKILL.md`, `rules/AGENTS.md`, and the interactive **ZotWeave Live** MCP App (`global` left-sidebar full page + `aux_pane` conversation side pane):
     - **Papers & Live Activity Telemetry**: Automatically tracks every ZotWeave call across sessions/projects, deduplicates touched papers, and tags `semantic` / `read` / `cited` / `note` actions.
     - **Interactive Zotero Workbench**: Search Zotero (Hybrid RRF / Int8 Semantic / FTS5 / Metadata) with zero LLM token cost, inspect abstracts, Main vs. Supplementary PDFs, verbatim highlights & BibTeX, **Open in Zotero**, **Attach to Chat**, and **Ask Agent to Read**.
     - **Index & Health Monitor**: Live Zotero `/health`, Int8 vector count & DB size, and one-click incremental build / retry / pause / resume controls.
   - **DeepSeek Harness (`dsh`)** (`packages/dsh-zotweave/`): Official DSH bundle plugin (`dsh plugin add`) with native bilingual metadata, icon, 23 zero-subprocess `@deepseek-ai/dsh-tools`, and a live **DSH Settings & Search Card** (`desktop` / `web`) with real-time Zotero status, session telemetry, quick search, BibTeX copy, and hot-reloading settings (`desktop`, `web`, `headless`, `tui`).
   - **OpenAI Codex** (`plugins/codex/`): Native Codex plugin with `.codex-plugin/plugin.json`, `.mcp.json`, and `~/.codex/config.toml` installer.
   - **Claude Code & Claude Desktop** (`plugins/claude/`): Native Claude plugin with `.claude-plugin/plugin.json`, `.mcp.json`, `SKILL.md`, and local Stdio bridge.

---

## Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Zotero 7 / 8 / 9 / 10 Desktop  (Single Source of Truth)                │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  ZotWeave XPI Plugin  (zotweave@suool.dev)                        │  │
│  │  Mozilla HttpServer · 127.0.0.1:23121 (optional 0.0.0.0 + Token)  │  │
│  │  POST /mcp (Streamable HTTP 2025-03-26) · GET /health             │  │
│  │  23 Tools: Browse · FTS5 · Int8 Semantic · PDF · Cite · Write     │  │
│  └──────────────────────────────┬────────────────────────────────────┘  │
└─────────────────────────────────┼───────────────────────────────────────┘
                                  │ Loopback / LAN HTTP (Host/Origin/Token guarded)
         ┌────────────────────────┼────────────────────────┐
         ▼                        ▼                        ▼
┌────────────────┐     ┌─────────────────────┐     ┌───────────────────────┐
│  dsh-zotweave  │     │  packages/core +    │     │  Direct Streamable    │
│  Native Cordis │     │  mcp-bridge (Stdio) │     │  HTTP (optional)      │
│  Plugin        │     └──────────┬──────────┘     └───────────┬───────────┘
└───────┬────────┘                │                            │
        ▼                         ▼                            ▼
  DeepSeek Harness       Antigravity · Codex          Antigravity · Claude Code
  (desktop/web/headless) Claude Code · Desktop        Cursor · Cherry Studio
```

---

## Tool Catalog (23 Tools)

| Domain | Tools | Highlights |
| :--- | :--- | :--- |
| **Browse** | `zotweave_list_libraries`, `zotweave_list_collections`, `zotweave_get_collection_items`, `zotweave_list_tags` | Personal + group libraries, recursive collection trees, tag counts |
| **Fast Search** | `zotweave_search`, `zotweave_search_fulltext`, `zotweave_search_annotations` | Weighted metadata ranking + Zotero native **FTS5** full-text search with snippets + highlight search |
| **Semantic & Index** | `zotweave_semantic_search`, `zotweave_find_similar`, `zotweave_semantic_status`, `zotweave_manage_index` | Universal Embedding URL, **Int8 quantized** local non-cloud SQLite index, notes/highlights priority, reference stripping, multi-PDF main/supplementary budgeting, **Hybrid RRF** fusion |
| **Deep Read** | `zotweave_get_item`, `zotweave_read_content`, `zotweave_get_annotations` | **Page-range (`pageStart`/`pageEnd`) & cursor-paged (`offset`/`maxChars`)** PDF/note reader (prefers main PDF by default, supports reading supplementary PDFs via `attachmentKey`) + 5 content/token presets |
| **Citations** | `zotweave_export_citation`, `zotweave_list_citation_styles` | Zero-dependency native Zotero BibTeX/BibLaTeX/CSL-JSON/CSL formatting, automatically enhanced when **Better BibTeX** is installed |
| **Safe Writes** | `zotweave_add_by_identifier`, `zotweave_create_item`, `zotweave_update_item`, `zotweave_manage_tags`, `zotweave_upsert_note`, `zotweave_manage_collection`, `zotweave_trash_items` | Official Zotero translators for DOI/arXiv/PMID/ISBN with duplicate check, Markdown→Zotero HTML notes, before/after diffs, recoverable Trash (off by default) |

---

## Quick Start

### Step 1: Install the Zotero Plugin (`.xpi`)

Download `zotweave-0.0.2.xpi` from [GitHub Releases](https://github.com/SuooL/zotweave/releases), or build from source:

```bash
cd zotero-plugin && npm ci && cd ..
cd packages/live-ui && npm ci && cd ../..
npm run build
```

This generates `zotero-plugin/dist/zotweave-0.0.2.xpi` (and `zotweave.xpi`):

1. Open **Zotero 7 / 8 / 9 / 10**.
2. Go to **Tools → Plugins**, click the gear icon → **Install Plugin From File...**, and select `zotweave-0.0.2.xpi` (or `zotweave.xpi`).
3. Open **Zotero Preferences → ZotWeave** and confirm the status pill shows **`127.0.0.1:23121`**.

> **Migrating from another Zotero MCP plugin?**  
> ZotWeave defaults to port `23121` so you can verify it side-by-side before uninstalling any older plugin on `23120`.

### Step 2: Optional — Local Apple MPS / CUDA Embedding Server

If you want local cross-lingual semantic search (`BAAI/bge-m3`) without Ollama or cloud API costs:

```bash
# Run directly in foreground (default port 11435, auto-unloads weights after 600s idle)
npm run embed:server

# On macOS: install as a persistent LaunchAgent (auto-starts on login)
npm run embed:service:install
npm run embed:service:status
```

Then in **Zotero Preferences → ZotWeave → Semantic & API**, click the **`Local MPS (bge-m3)`** chip (`http://127.0.0.1:11435/v1`), click **Test Connection**, and build your index on the **Index & Stats** tab.

### Step 3: Pair & Install Your AI Client Plugin(s)

Once the Zotero `.xpi` is running on `127.0.0.1:23121`, connect your AI client(s). All client bundles—including the pre-built **ZotWeave Live** UI—are checked into `plugins/`, so **no `npm install` or build step is required** to install client adapters.

#### Antigravity (Recommended Native Plugin + ZotWeave Live UI)

- **Option A — One-command installer (Recommended, auto-detects Node path on macOS):**
  ```bash
  git clone https://github.com/SuooL/zotweave.git
  cd zotweave
  node scripts/install.mjs --target antigravity
  ```
- **Option B — Direct Release ZIP (no `git clone`):**
  1. Download `zotweave-antigravity-0.0.2.zip` from [GitHub Releases](https://github.com/SuooL/zotweave/releases).
  2. Unzip it into `~/.gemini/config/plugins/zotweave/` (ensure `node` is in your PATH, or set `"command"` in `mcp_config.json` to your Node binary such as `/opt/homebrew/bin/node`).

Antigravity automatically discovers `~/.gemini/config/plugins/zotweave/` without requiring a restart:
- **Left Sidebar**: Open **`ZotWeave Live`** for the full-page literature dashboard, interactive Zotero search, and index manager.
- **Conversation Side Pane**: Click **`+` → `ZotWeave Live`** (or ask Antigravity to open ZotWeave Live) to track papers touched in your project and use **Attach to Chat** / **Ask Agent to Read**.
- **Plugin Management**: Go to **Customizations → Plugins → Installed → `ZotWeave`** to toggle, inspect, or uninstall.
- **Upgrade / Uninstall**: Re-run `node scripts/install.mjs --target antigravity` to upgrade, or pass `--uninstall` to remove.

#### DeepSeek Harness (`dsh`) (Official Bundle Plugin + Native Settings & Search Card)

- **Option A — One-command install from GitHub Release (no `git clone`):**
  ```bash
  # Desktop / Web / Headless (pick the profile(s) you use)
  dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  dsh plugin --profile web add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  dsh plugin --profile headless add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  ```
  Restart DeepSeek Harness and toggle **ZotWeave** on in the **Plugins** page to open its native card (live Zotero status, Int8 index controls, quick Zotero search, session call telemetry, and hot-reloading connection/tool settings).

- **Option B — Local checkout installer (installs & auto-enables across all existing DSH profiles):**
  ```bash
  node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless
  ```

#### OpenAI Codex & Claude Code

```bash
# OpenAI Codex (skill + ~/.codex/config.toml)
node scripts/install.mjs --target codex

# Claude Code (skill + claude mcp add)
node scripts/install.mjs --target claude

# Or install all 4 clients at once
node scripts/install.mjs --target all --dsh-profile desktop,web,headless

# Custom Zotero URL, Bearer token, or read-only mode
node scripts/install.mjs --target antigravity,dsh,codex --url http://127.0.0.1:23121/mcp --mode readwrite
```

### Step 4: Verify with Doctor & Tests

```bash
npm run doctor
npm test
npm run test:live   # Requires Zotero running with ZotWeave .xpi installed
```

---

## Security & Safety Model

- **Loopback-Only Default**: Mozilla `HttpServer` binds strictly to `127.0.0.1` by default; non-loopback `Host` and cross-site `Origin` headers receive `403 Forbidden` (DNS rebinding protection).
- **Optional Remote Access + Bearer Auth**: Enabling `0.0.0.0` remote listening guards non-localhost requests with mandatory Bearer Token authentication (`401 Unauthorized` when missing/invalid).
- **Two-Layer Write Guards**:
  - `mode = "readonly"` blocks all create/update/note/tag/collection/trash calls on both Zotero and client adapters.
  - `allowTrash` is **`false` by default**; even when enabled, `zotweave_trash_items` only moves items to Zotero's recoverable Trash and never permanently deletes items.
- **Proxy Immunity**: `packages/core` connects directly to loopback `127.0.0.1` via `node:http`, preventing `HTTP_PROXY` / `HTTPS_PROXY` environment variables from hijacking local Zotero traffic.

---

## Development & Release Workflow

ZotWeave enforces a strict **`feature/*` → local CI → PR (`Squash Auto-Merge`) → `dev` → Release PR → `main` → `vX.Y.Z` Tag** workflow. Direct commits and pushes to `dev` and `main` are blocked by GitHub branch protection (`enforce_admins: true`), and releases are tagged exclusively on `main`.

- Contributor guidelines & branch rules: [CONTRIBUTING.md](./CONTRIBUTING.md)
- Repository AI/agent engineering rules: [AGENTS.md](./AGENTS.md)
- Full branch topology, quality gates & release pipeline: [docs/development-workflow.md](./docs/development-workflow.md)

---

## License

MIT © SuooL & Contributors
