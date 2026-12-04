#!/usr/bin/env node
/**
 * Verify that running `scripts/sync.mjs` produces zero drift against tracked files.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

execFileSync(process.execPath, [path.join(root, "scripts/sync.mjs")], { stdio: "inherit" });

try {
  execFileSync(
    "git",
    [
      "diff",
      "--exit-code",
      "--",
      "plugins/",
      "packages/dsh-zotweave/lib/client.mjs",
      "packages/dsh-zotweave/lib/client-ui.js",
      "packages/dsh-zotweave/icon.svg",
    ],
    {
      cwd: root,
      stdio: "inherit",
    }
  );
  console.log("verify:sync passed — zero drift across all client adapter bundles.");
} catch {
  console.error("\nverify:sync failed: client adapter copies are out of sync with shared/ or packages/core.");
  console.error("Run `npm run sync` and commit the updated files.");
  process.exit(1);
}
