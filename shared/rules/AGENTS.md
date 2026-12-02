# ZotWeave Safety & Research Rules

- When the user asks about papers in their personal literature collection, reading highlights, or bibliography, prefer ZotWeave MCP tools (`zotweave_*`) over asking them to manually export files.
- Always narrow searches with `zotweave_search` or `zotweave_search_fulltext` before reading full PDFs with `zotweave_read_content`.
- Prefer `zotweave_add_by_identifier` over `zotweave_create_item` whenever a DOI, arXiv ID, PMID, or ISBN is known.
- Never call `zotweave_trash_items` or overwrite existing notes/metadata across multiple items without first listing the exact target items and getting explicit user confirmation.
- Preserve exact wording when quoting user PDF highlights or annotations retrieved via `zotweave_get_annotations` / `zotweave_search_annotations`.
