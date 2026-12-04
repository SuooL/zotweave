#!/usr/bin/env node
/**
 * Sync single-source-of-truth shared assets (SKILL.md, AGENTS.md, logo.svg)
 * and zero-dependency core/bridge files into every client adapter package.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function copyFile(srcRel, dstRel, executable = false) {
  const src = path.join(root, srcRel);
  const dst = path.join(root, dstRel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  if (executable) {
    fs.chmodSync(dst, 0o755);
  }
}

// 1. Sync shared SKILL.md into all MCP client plugins
for (const plugin of ["antigravity", "claude", "codex"]) {
  copyFile("shared/skills/zotweave/SKILL.md", `plugins/${plugin}/skills/zotweave/SKILL.md`);
  copyFile("shared/assets/logo.svg", `plugins/${plugin}/assets/logo.svg`);
  copyFile("packages/core/src/client.mjs", `plugins/${plugin}/bridge/client.mjs`);
  copyFile("packages/mcp-bridge/src/activity-store.mjs", `plugins/${plugin}/bridge/activity-store.mjs`);
  copyFile("packages/mcp-bridge/bin/zotweave-mcp-bridge.mjs", `plugins/${plugin}/bridge/zotweave-mcp-bridge.mjs`, true);
}

// 2. Antigravity plugin rules & bundled ZotWeave Live MCP App UI
copyFile("shared/rules/AGENTS.md", "plugins/antigravity/rules/AGENTS.md");
if (fs.existsSync(path.join(root, "packages/live-ui/dist/app.html"))) {
  copyFile("packages/live-ui/dist/app.html", "plugins/antigravity/ui/app.html");
}

// 3. Codex skill assets icon
copyFile("shared/assets/logo.svg", "plugins/codex/skills/zotweave/assets/logo.svg");

// 4. DeepSeek Harness (dsh-zotweave) standalone core client & icon copy
copyFile("packages/core/src/client.mjs", "packages/dsh-zotweave/lib/client.mjs");
copyFile("shared/assets/logo.svg", "packages/dsh-zotweave/icon.svg");

console.log("Synced shared skills, rules, assets, and bridge into antigravity, claude, codex, and dsh-zotweave.");
