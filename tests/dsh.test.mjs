import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dshPkgDir = path.resolve(__dirname, "../packages/dsh-zotweave");

test("dsh-zotweave package manifest and Cordis patch are valid and synced", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(dshPkgDir, "package.json"), "utf8"));
  assert.equal(pkg.name, "dsh-zotweave");
  assert.equal(pkg.dsh?.bundle?.patch, "./cordis.patch.yml");
  assert.ok(fs.existsSync(path.join(dshPkgDir, "cordis.patch.yml")));
  assert.ok(fs.existsSync(path.join(dshPkgDir, "lib/index.js")));
  assert.ok(fs.existsSync(path.join(dshPkgDir, "lib/client.mjs")));

  const src = fs.readFileSync(path.join(dshPkgDir, "lib/index.js"), "utf8");
  assert.match(src, /export const name = "dsh-zotweave"/);
  assert.match(src, /export const Config = Schema\.object/);
  assert.match(src, /export function apply\(ctx/);
  assert.match(src, /zotweave_search_fulltext/);
  assert.match(src, /zotweave_add_by_identifier/);
  assert.match(src, /zotweave_upsert_note/);
});
