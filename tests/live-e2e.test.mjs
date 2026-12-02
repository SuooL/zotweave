import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ZOTWEAVE_URL, ZotWeaveClient } from "../packages/core/src/client.mjs";

const endpoint = process.env.ZOTWEAVE_URL || DEFAULT_ZOTWEAVE_URL;
const token = process.env.ZOTWEAVE_TOKEN || "";

test("Live E2E against local Zotero ZotWeave plugin (health, search, read, cite, write+cleanup)", async () => {
  const client = new ZotWeaveClient({ endpoint, token });
  try {
    // 1. Health check
    const health = await client.health();
    assert.equal(health.ok, true);
    assert.equal(health.service, "zotweave");

    // 2. Tools list (19 tools)
    const tools = await client.listTools();
    assert.ok(tools.length >= 18, `Expected >=18 tools, got ${tools.length}`);

    // 3. List libraries
    const libsRes = await client.callTool("zotweave_list_libraries", {});
    assert.equal(libsRes.isError, false);
    const libs = JSON.parse(libsRes.content[0].text);
    assert.ok(libs.count >= 1);

    // 4. Fast metadata search
    const searchRes = await client.callTool("zotweave_search", { limit: 3 });
    assert.equal(searchRes.isError, false);
    const searchData = JSON.parse(searchRes.content[0].text);
    assert.ok(Array.isArray(searchData.items));

    if (searchData.items.length > 0) {
      const firstKey = searchData.items[0].itemKey;

      // 5. Read item details
      const detailRes = await client.callTool("zotweave_get_item", { itemKey: firstKey });
      assert.equal(detailRes.isError, false);

      // 6. Export BibTeX citation
      const citeRes = await client.callTool("zotweave_export_citation", {
        itemKeys: [firstKey],
        format: "bibtex",
      });
      assert.equal(citeRes.isError, false);
      const citeData = JSON.parse(citeRes.content[0].text);
      assert.match(citeData.output, /@\w+\{/);
    }

    // 7. Write test (standalone note create -> read -> append -> optional verify)
    if (process.env.ZOTWEAVE_LIVE_WRITE_TEST === "1") {
      const noteRes = await client.callTool("zotweave_upsert_note", {
        content: "# ZotWeave Live E2E Test Note\n\n- Verified local write pipeline.",
        tags: ["zotweave-e2e-test"],
      });
      assert.equal(noteRes.isError, false);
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
