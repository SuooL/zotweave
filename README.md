# ZotWeave

<p align="center">
  <img src="./shared/assets/logo.svg" alt="ZotWeave Logo" width="96" height="96" />
</p>

**Weave your local Zotero library directly into every AI agent.**  
**将本地 Zotero 文献库无缝织入 Antigravity、DeepSeek Harness (`dsh`)、OpenAI Codex 与 Claude。**

ZotWeave is a **100% self-contained, open-source full-stack suite** consisting of:

1. **One Unified Zotero 7–10 Plugin (`zotero-plugin/`)** — our own lightweight `.xpi` plugin hosting a strict **MCP Streamable HTTP (`2025-03-26`)** server inside Zotero (`127.0.0.1:23121` by default, optional `0.0.0.0` remote access with Bearer token enforcement, 5 content/token budget presets, bilingual 5-tab preferences UI) with **23 high-cohesion tools**: fast metadata & native FTS5 full-text search, **Int8-quantized local non-cloud semantic search** (universal OpenAI-compatible / Ollama / LAN URL + hybrid RRF), paged PDF reading, highlight extraction, zero-dependency BibTeX/CSL citations (with optional Better BibTeX citekey enhancement), and safe library writes.
2. **Native Multi-Agent Adapters (`plugins/` & `packages/`)** — each AI platform gets its own idiomatic native integration, sharing one single source of truth for workflows (`SKILL.md`), write-safety rules (`AGENTS.md`), and loopback-safe HTTP client (`packages/core`):
   - **Antigravity** — Native Plugin (`plugins/antigravity/`) with `plugin.json`, `mcp_config.json`, `skills/`, `rules/AGENTS.md`, and zero-dependency Stdio↔HTTP bridge (or direct Streamable HTTP).
   - **DeepSeek Harness (`dsh`)** — Native Cordis Plugin (`packages/dsh-zotweave/`) registering tools directly via `@deepseek-ai/dsh-tools` (`defineTool`) with no extra bridge subprocess, compatible with `desktop`, `web`, and `headless` profiles.
   - **OpenAI Codex** — Native Codex Plugin (`plugins/codex/`) with `.codex-plugin/plugin.json`, `.mcp.json`, `agents/openai.yaml`, and `~/.codex/config.toml` installer.
   - **Claude Code & Claude Desktop** — Native Claude Code Plugin (`plugins/claude/`) with `.claude-plugin/plugin.json`, `.mcp.json`, `SKILL.md`, and local Stdio bridge.

---

## Architecture / 架构总览

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Zotero 7 / 8 / 9 / 10 Desktop  (Single Source of Truth)                │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  ZotWeave XPI Plugin  (zotweave@suool.dev)                        │  │
│  │  Mozilla HttpServer · 127.0.0.1:23121 (configurable)              │  │
│  │  POST /mcp (Streamable HTTP 2025-03-26) · GET /health             │  │
│  │  19 Tools: Metadata · FTS5 Fulltext · Paged PDF · Cite · Write    │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ Loopback HTTP (Host/Origin/Token guarded)
       ┌────────────────────────┼────────────────────────┐
       ▼                        ▼                        ▼
┌──────────────┐     ┌─────────────────────┐     ┌───────────────────────┐
│ dsh-zotweave │     │  packages/core +    │     │  Direct Streamable    │
│ Native Cordis│     │  mcp-bridge (Stdio) │     │  HTTP (optional)      │
│ Plugin       │     └──────────┬──────────┘     └───────────┬───────────┘
└──────┬───────┘                │                            │
       ▼                        ▼                            ▼
 DeepSeek Harness      Antigravity · Codex          Antigravity · Claude Code
 (desktop/web/headless) Claude Code · Desktop        Cursor · Cherry Studio
```

---

## Tool Catalog (23 Tools) / 工具清单

| Domain | Tools | Highlights |
| :--- | :--- | :--- |
| **Browse** | `zotweave_list_libraries`, `zotweave_list_collections`, `zotweave_get_collection_items`, `zotweave_list_tags` | Personal + group libraries, recursive collection trees, tag counts |
| **Fast Search** | `zotweave_search`, `zotweave_search_fulltext`, `zotweave_search_annotations` | Weighted metadata ranking + Zotero native **FTS5** full-text search with snippets + highlight search |
| **Semantic & Index** | `zotweave_semantic_search`, `zotweave_find_similar`, `zotweave_semantic_status`, `zotweave_manage_index` | Universal Embedding URL (local Ollama / LAN / OpenAI), **Int8 quantized** local non-cloud SQLite index (~30–50× smaller), **Hybrid RRF** fusion, pause/resume/retry/auto-update |
| **Deep Read** | `zotweave_get_item`, `zotweave_read_content`, `zotweave_get_annotations` | **Page-range (`pageStart`/`pageEnd`) & cursor-paged (`offset`/`maxChars`)** PDF/note reader + 5 configurable content/token budget presets |
| **Citations** | `zotweave_export_citation`, `zotweave_list_citation_styles` | Zero-dependency native Zotero BibTeX/BibLaTeX/CSL-JSON/CSL formatting, automatically enhanced when **Better BibTeX** is installed |
| **Safe Writes** | `zotweave_add_by_identifier`, `zotweave_create_item`, `zotweave_update_item`, `zotweave_manage_tags`, `zotweave_upsert_note`, `zotweave_manage_collection`, `zotweave_trash_items` | Official Zotero translators for DOI/arXiv/PMID/ISBN with duplicate check, Markdown→Zotero HTML notes, before/after diffs, recoverable Trash (off by default) |

---

## Quick Start / 快速开始

### Step 1: Build & Install the Zotero Plugin (`.xpi`)

```bash
cd zotero-plugin && npm install && cd ..
npm run build
```

This builds `zotero-plugin/dist/zotweave-0.1.0.xpi` (and `zotweave.xpi`):

1. Open **Zotero 7 / 8 / 9 / 10**.
2. Go to **Tools → Plugins** (`工具 → 插件`), click the gear icon → **Install Plugin From File...** (`从文件安装插件...`), and select `zotero-plugin/dist/zotweave.xpi`.
3. Open **Zotero Preferences → ZotWeave** to verify the status badge shows **Running :23121** (you can change the port, toggle Read-Only mode, enable Trash, or set an optional Bearer token at any time).

> **Migrating from another Zotero MCP plugin?**  
> ZotWeave defaults to port `23121` so you can verify everything side-by-side before uninstalling any older plugin on `23120`. Once verified, uninstall the old plugin and optionally switch ZotWeave's port in **Preferences → ZotWeave**.

### Step 2: Install Your AI Client Adapter(s)

```bash
# Install for Antigravity, DeepSeek Harness (dsh), and OpenAI Codex
node scripts/install.mjs --target antigravity,dsh,codex --dsh-profile headless,desktop

# Or install for all 4 clients (including Claude Code)
node scripts/install.mjs --target all

# Custom port or read-only mode
node scripts/install.mjs --target antigravity,codex --url http://127.0.0.1:23121/mcp --mode readwrite
```

### Step 3: Verify Everything with Doctor

```bash
npm run doctor
npm test
npm run test:live   # Requires Zotero running with ZotWeave .xpi installed
```

---

## Security & Safety Model / 安全设计

- **Loopback Only**: Mozilla `HttpServer` binds strictly to `127.0.0.1`; requests with non-loopback `Host` or cross-site `Origin` headers receive `403 Forbidden` (DNS rebinding protection).
- **Optional Bearer Token**: Generate a random token directly inside **Zotero Preferences → ZotWeave** and pass it via `ZOTWEAVE_TOKEN` (or `token` in `cordis.patch.yml`).
- **Two-Layer Write Guards**:
  - `mode = "readonly"` blocks all write/trash calls both in Zotero and in client adapters.
  - `allowTrash` is **`false` by default**; even when enabled, `zotweave_trash_items` only moves items to Zotero's recoverable Trash and never permanently deletes items.
- **Proxy Immunity**: `packages/core` uses Node's `node:http` directly to loopback `127.0.0.1`, preventing `HTTP_PROXY` / `HTTPS_PROXY` variables from hijacking local Zotero traffic.

---

## Development & Branching Workflow / 开发规范

ZotWeave follows a strict **`main` ← `dev` ← `feat/*` / `fix/*`** workflow with automated CI (`build`, `verify:sync`, unit & bridge tests) and tag-driven `.xpi` GitHub Releases.

- Full contributor rules & commit conventions: [CONTRIBUTING.md](./CONTRIBUTING.md)
- Branch topology, merge gates, release pipeline & GitHub branch protection: [docs/development-workflow.md](./docs/development-workflow.md)

---

## License

MIT © SuooL & Contributors
