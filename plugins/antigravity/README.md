# ZotWeave for Antigravity

Weave your local **Zotero 7–10** library directly into Antigravity — 100% local, zero cloud lock-in, powered by a unified Zotero Streamable HTTP MCP plugin (`127.0.0.1:23121`) and a zero-dependency Stdio↔HTTP bridge.

## What This Plugin Provides

- **ZotWeave Live MCP App (`zotweave_live` — Side Pane & Global Sidebar)**:
  - Interactive live dashboard showing unique papers retrieved/read in the current project or session, real-time MCP tool activity timeline, interactive Zotero search (Hybrid RRF / Int8 Semantic / FTS5 / Metadata), paper inspector (abstract, main & supplementary PDFs, verbatim highlights, BibTeX), one-click **Open in Zotero**, **Attach to Chat**, **Ask Agent to Read**, and semantic index health/controls.
- **MCP Server (`zotweave_zotweave` — 23 Tools)**:
  - **Browse**: `zotweave_list_libraries`, `zotweave_list_collections`, `zotweave_get_collection_items`, `zotweave_list_tags`
  - **Fast Search**: `zotweave_search` (weighted metadata + structured filters), `zotweave_search_fulltext` (Zotero native FTS5 snippets), `zotweave_search_annotations`
  - **Local Int8 Semantic Search & Index**: `zotweave_semantic_search` (cross-lingual + Hybrid RRF), `zotweave_find_similar`, `zotweave_semantic_status`, `zotweave_manage_index`
  - **Deep Read**: `zotweave_get_item`, `zotweave_read_content` (page-range & cursor-paged PDF/note reader with automatic main vs. supplementary PDF ordering), `zotweave_get_annotations`
  - **Citations**: `zotweave_export_citation` (BibTeX/BibLaTeX/CSL-JSON/CSL, auto-enhanced with Better BibTeX), `zotweave_list_citation_styles`
  - **Safe Writes**: `zotweave_add_by_identifier` (DOI/arXiv/PMID/ISBN), `zotweave_create_item`, `zotweave_update_item`, `zotweave_manage_tags`, `zotweave_upsert_note`, `zotweave_manage_collection`, `zotweave_trash_items` (off by default; recoverable Trash only)
- **Skill (`zotweave`)**: Guides Antigravity through token-efficient search → targeted page reading → highlight citation → structured Markdown notes.
- **Safety Rules (`rules/AGENTS.md`)**: Preserves exact highlight wording, prefers identifier import over manual creation, and requires confirmation before trashing or bulk-modifying items.

## Requirements

1. **Zotero 7–10 Desktop** running with the **ZotWeave `.xpi`** plugin enabled (`http://127.0.0.1:23121/mcp`).
2. *(Optional for Semantic Search)* Local Apple MPS/CUDA embedding server (`npm run embed:service:install`, port `11435`), Ollama (`11434`), or any OpenAI-compatible embedding endpoint configured in **Zotero Preferences → ZotWeave → Semantic & API**.

## Links

- Repository & Releases: https://github.com/SuooL/zotweave
- English & Chinese Docs: `README.md` / `README.zh-CN.md`
