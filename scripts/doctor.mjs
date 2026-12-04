#!/usr/bin/env node
/**
 * ZotWeave end-to-end diagnostic doctor.
 * Checks XPI build, live Zotero ZotWeave endpoint, MCP handshake, and all 4 client installations.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_ZOTWEAVE_URL, ZotWeaveClient } from "../packages/core/src/client.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const home = os.homedir();

const url = process.env.ZOTWEAVE_URL || DEFAULT_ZOTWEAVE_URL;
const token = process.env.ZOTWEAVE_TOKEN || "";

function statusLine(ok, label, detail) {
  const icon = ok ? "OK  " : "MISS";
  console.log(`[${icon}] ${label.padEnd(28)} ${detail}`);
}

console.log("=== ZotWeave Doctor ===\n");

// 1. Built XPI
const xpiPath = path.join(root, "zotero-plugin/dist/zotweave.xpi");
statusLine(
  fs.existsSync(xpiPath),
  "Zotero XPI build",
  fs.existsSync(xpiPath)
    ? `${xpiPath} (${(fs.statSync(xpiPath).size / 1024).toFixed(1)} KB)`
    : "Not built yet — run: npm run build:xpi"
);

// 2. Live Zotero ZotWeave MCP Server
const client = new ZotWeaveClient({ endpoint: url, token });
try {
  const health = await client.health();
  statusLine(
    true,
    "Zotero ZotWeave /health",
    `v${health.pluginVersion} on Zotero ${health.zoteroVersion} (bind=${health.bindHost || "127.0.0.1"}:${health.port}, mode=${health.mode}, preset=${health.contentPreset || "standard"}, semantic=${Boolean(health.semanticEnabled)}, libs=${health.librariesCount})`
  );
  const tools = await client.listTools();
  statusLine(true, "Zotero ZotWeave /mcp", `Handshake OK — ${tools.length} tools exposed`);
  await client.close();
} catch (err) {
  statusLine(false, "Zotero ZotWeave server", err.message);
}

// 3. Antigravity plugin
const agyDir = path.join(home, ".gemini/config/plugins/zotweave/plugin.json");
statusLine(fs.existsSync(agyDir), "Antigravity plugin", fs.existsSync(agyDir) ? path.dirname(agyDir) : "Not installed");

// 4. DeepSeek Harness (dsh)
for (const profile of ["desktop", "web", "headless"]) {
  const profileDir = path.join(home, ".dsh/profiles", profile);
  if (!fs.existsSync(profileDir)) continue;
  const pkgPath = path.join(profileDir, "package.json");
  const modDir = path.join(profileDir, "node_modules/dsh-zotweave");
  let depSpec = null;
  let bundled = false;
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      depSpec = pkg?.dependencies?.["dsh-zotweave"] || null;
      bundled = Array.isArray(pkg?.dsh?.profile?.bundles) && pkg.dsh.profile.bundles.includes("dsh-zotweave");
    } catch {
      // Ignore malformed JSON
    }
  }
  const installed = Boolean(depSpec) && fs.existsSync(modDir);
  const ok = installed && bundled;
  const detail = ok
    ? `Installed & enabled (${depSpec})`
    : installed
      ? `Installed (${depSpec}) — enable in DSH Plugins page`
      : fs.existsSync(modDir)
        ? "Legacy unmanaged copy — re-run: node scripts/install.mjs --target dsh"
        : "Not installed";
  statusLine(ok, `DeepSeek Harness (${profile})`, detail);
}

// 5. OpenAI Codex
const codexCfg = path.join(home, ".codex/config.toml");
const codexSkill = path.join(home, ".codex/skills/zotweave/SKILL.md");
const codexConfigured = fs.existsSync(codexCfg) && fs.readFileSync(codexCfg, "utf8").includes("[mcp_servers.zotweave]");
statusLine(
  codexConfigured && fs.existsSync(codexSkill),
  "OpenAI Codex",
  codexConfigured && fs.existsSync(codexSkill) ? "config.toml + skill installed" : "Not installed"
);

// 6. Claude Code
const claudeSkill = path.join(home, ".claude/skills/zotweave/SKILL.md");
statusLine(
  fs.existsSync(claudeSkill),
  "Claude Code skill",
  fs.existsSync(claudeSkill) ? claudeSkill : "Packaged in plugins/claude (not installed locally)"
);
