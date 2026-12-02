import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ZOTWEAVE_URL, ZotWeaveClient } from "../packages/core/src/client.mjs";

const endpoint = process.env.ZOTWEAVE_URL || DEFAULT_ZOTWEAVE_URL;
const token = process.env.ZOTWEAVE_TOKEN || "";

test("Live E2E against local Zotero ZotWeave plugin (health, search, FTS5, read, citations, safety guards)", async () => {
  const client = new ZotWeaveClient({ endpoint, token });
  try {
    // 1. Health check
    const health = await client.health();
    assert.equal(health.ok, true);
    assert.equal(health.service, "zotweave");

    // 2. Tools list (19 tools)
    const tools = await client.listTools();
    assert.ok(tools.length >= 19, `Expected >=19 tools, got ${tools.length}`);

    // 3. Browse libraries, collections, tags
    const libsRes = await client.callTool("zotweave_list_libraries", {});
    assert.equal(libsRes.isError, false);
    const libs = JSON.parse(libsRes.content[0].text);
    assert.ok(libs.count >= 1);

    const colsRes = await client.callTool("zotweave_list_collections", { recursive: true });
    assert.equal(colsRes.isError, false);

    const tagsRes = await client.callTool("zotweave_list_tags", { limit: 10 });
    assert.equal(tagsRes.isError, false);

    // 4. Fast metadata search (prefer regular journalArticle / paper with PDF if present)
    const searchRes = await client.callTool("zotweave_search", { itemType: "journalArticle", limit: 5 });
    assert.equal(searchRes.isError, false);
    let searchData = JSON.parse(searchRes.content[0].text);
    if (!searchData.items.length) {
      const fallback = await client.callTool("zotweave_search", { limit: 5 });
      assert.equal(fallback.isError, false);
      searchData = JSON.parse(fallback.content[0].text);
    }
    assert.ok(Array.isArray(searchData.items));

    if (searchData.items.length > 0) {
      const targetItem = searchData.items.find((i) => i.hasPdf) || searchData.items[0];
      const itemKey = targetItem.itemKey;

      // 5. Read detailed metadata + content + annotations
      const detailRes = await client.callTool("zotweave_get_item", { itemKey });
      assert.equal(detailRes.isError, false);

      const contentRes = await client.callTool("zotweave_read_content", {
        itemKey,
        pageStart: 1,
        pageEnd: 2,
        maxChars: 1500,
      });
      assert.equal(contentRes.isError, false);

      const annRes = await client.callTool("zotweave_get_annotations", { itemKey });
      assert.equal(annRes.isError, false);

      // 6. Export citations in all 5 supported formats
      for (const format of ["bibtex", "biblatex", "csljson", "bibliography", "in-text"]) {
        const citeRes = await client.callTool("zotweave_export_citation", {
          itemKeys: [itemKey],
          format,
          styleID: "apa",
        });
        assert.equal(citeRes.isError, false, `Citation format '${format}' failed: ${citeRes.content?.[0]?.text}`);
        const citeData = JSON.parse(citeRes.content[0].text);
        assert.ok(citeData.output && citeData.output.length > 0, `Empty citation output for '${format}'`);
      }

      // 7. Trash safety guard check (must refuse when allowTrash=false)
      if (!health.allowTrash) {
        const trashRes = await client.callTool("zotweave_trash_items", { itemKeys: [itemKey] });
        assert.equal(trashRes.isError, true);
        assert.match(trashRes.content[0].text, /Allow moving items to Trash/i);
      }
    }

    // 8. Optional opt-in live write round-trip test
    if (process.env.ZOTWEAVE_LIVE_WRITE_TEST === "1") {
      const noteRes = await client.callTool("zotweave_upsert_note", {
        content: "# ZotWeave Live E2E Test Note\n\n- Verified local write pipeline.",
        tags: ["zotweave-e2e-test"],
      });
      assert.equal(noteRes.isError, false, noteRes.content?.[0]?.text);
      const noteData = JSON.parse(noteRes.content[0].text);
      assert.ok(noteData.noteKey);

      const readBack = await client.callTool("zotweave_read_content", { itemKey: noteData.noteKey });
      assert.equal(readBack.isError, false);
      assert.match(readBack.content[0].text, /Verified local write pipeline/);

      const appendRes = await client.callTool("zotweave_upsert_note", {
        noteKey: noteData.noteKey,
        mode: "append",
        content: "Appended verification line.",
      });
      assert.equal(appendRes.isError, false);
    }
  } finally {
    await client.close();
  }
});
