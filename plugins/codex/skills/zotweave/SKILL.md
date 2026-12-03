---
name: zotweave
description: >-
  Search, read, cite, and organize your local Zotero library through ZotWeave.
  Use whenever the user asks to find papers in their Zotero library, search PDF
  full text or highlights/annotations, read papers in paged chunks, export
  BibTeX/CSL citations, add new papers by DOI/arXiv/PMID/ISBN, write structured
  Markdown reading notes, manage tags, or organize Zotero collections.
---

# ZotWeave — Local Zotero Research Workflow

ZotWeave connects you directly to the user's running Zotero desktop library via
a unified local MCP server (`http://127.0.0.1:23121/mcp` by default).

## 1. Fast Search Funnel (Avoid Context Overflow)

Always narrow before reading full text:

1. **Discover libraries / collections (when scoping)**:
   - `zotweave_list_libraries` (personal + group libraries)
   - `zotweave_list_collections` (`recursive: true` for full hierarchy, or `query` to locate a folder)
   - `zotweave_list_tags` (inspect existing tags before adding new ones)
2. **Metadata search first**:
   - Call `zotweave_search` with `query`, `author`, `tag`, `collectionKey`, `yearFrom`/`yearTo`.
   - Returns compact metadata + `itemKey` + `citationKey` (Better BibTeX when installed) + `hasPdf`.
3. **Full-text search when looking for methods, equations, datasets, or quotes inside PDFs**:
   - Call `zotweave_search_fulltext` — uses Zotero's native FTS5 full-text index and returns compact matching passages (`snippets`) instead of dumping whole PDFs.
4. **Concept / cross-lingual semantic search (when semantic indexing is enabled)**:
   - Call `zotweave_semantic_search` (supports `hybrid: true` RRF fusion combining Int8 semantic vectors with FTS5 full text) to discover conceptually related papers across languages even without exact keyword overlap.
   - Call `zotweave_find_similar` with an `itemKey` to expand from a known anchor paper.
   - Call `zotweave_semantic_status` to check index coverage/progress, or `zotweave_manage_index` to trigger incremental indexing (`build` / `index_item`).
5. **Personal highlights & reading notes**:
   - Call `zotweave_search_annotations` across the library or `zotweave_get_annotations` for a specific `itemKey`.
   - **Preserve exact wording** when quoting the user's personal highlights or comments.

## 2. Deep Reading (Paged & Token-Safe)

1. Call `zotweave_get_item` to inspect full bibliographic metadata, abstract, child notes, and attachment keys.
2. Call `zotweave_read_content` to read PDF full text or notes:
   - Use `pageStart` / `pageEnd` (e.g., pages 1–3 for abstract & intro, or specific methods pages) or `offset` / `maxChars` cursor paging when `hasMore: true`.
   - Never dump multiple 40-page PDFs in parallel when a targeted `zotweave_search_fulltext` or page slice suffices.

## 3. Citations & Bibliography

- **LaTeX / BibTeX / BibLaTeX / CSL-JSON**: Call `zotweave_export_citation` with `format: "bibtex"` (or `"biblatex"`, `"csljson"`). ZotWeave automatically uses Better BibTeX when installed for stable citekeys, and falls back to native Zotero exporters otherwise.
- **Formatted references or in-text citations**: Call `zotweave_export_citation` with `format: "bibliography"` or `"in-text"` (optionally discover `styleID` with `zotweave_list_citation_styles`, e.g. `apa`, `ieee`, `nature`, `china-national-standard-gb-t-7714-2015-numeric`).

## 4. Safe & Accurate Writes

1. **Adding papers**:
   - Whenever a **DOI, arXiv ID, PMID, ISBN, or ADS bibcode** is available, ALWAYS prefer `zotweave_add_by_identifier` (uses Zotero's official translators for clean item types, authors, and venues, with built-in duplicate checking).
   - Use `zotweave_create_item` only for grey literature without identifiers, or to attach a local file (`filePath`) to an existing `parentItemKey`.
2. **Writing notes**:
   - Use `zotweave_upsert_note` with clean Markdown (headings, bullet lists, tables, quotes); ZotWeave converts it cleanly to Zotero HTML.
   - Prefer `mode: "append"` when adding follow-up thoughts to an existing note unless the user asked to overwrite it.
3. **Organizing tags & collections**:
   - Check `zotweave_list_tags` first to avoid creating duplicate tag spellings.
   - Use `zotweave_manage_tags` and `zotweave_manage_collection`; report the returned before/after summary.
4. **Confirm destructive or bulk writes**:
   - Before calling `zotweave_trash_items`, overwriting an existing note, or bulk-editing tags/metadata across >3 items, list the target `itemKey`s and titles and confirm with the user unless they already gave explicit approval.

## 5. Troubleshooting

If a tool reports it cannot reach `127.0.0.1:23121`:
- Ask the user to verify Zotero is open and **Zotero Preferences → ZotWeave** shows the server as **Running**.
- Check whether the user configured a custom port or Bearer token (`ZOTWEAVE_URL` / `ZOTWEAVE_TOKEN`).
