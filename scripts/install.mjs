#!/usr/bin/env node
/**
 * ZotWeave Multi-Client Installer / Uninstaller.
 *
 * Usage:
 *   node scripts/install.mjs --target antigravity,dsh,codex [--url http://127.0.0.1:23121/mcp] [--mode readwrite] [--dsh-profile headless,desktop]
 *   node scripts/install.mjs --target all
 *   node scripts/install.mjs --target antigravity --uninstall
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const home = os.homedir();

function resolveStableNodeBin() {
  for (const candidate of ["/opt/homebrew/bin/node", "/usr/local/bin/node"]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return process.execPath;
}

function resolveDshBin() {
  for (const candidate of [
    "/usr/local/bin/dsh",
    "/opt/homebrew/bin/dsh",
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh",
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return "dsh";
}

function detectExistingDshProfiles() {
  const candidates = ["desktop", "web", "headless"];
  const found = candidates.filter((p) => fs.existsSync(path.join(home, ".dsh/profiles", p)));
  return found.length > 0 ? found : ["headless"];
}

function parseArgs(argv) {
  const opts = {
    targets: [],
    url: process.env.ZOTWEAVE_URL || "http://127.0.0.1:23121/mcp",
    mode: process.env.ZOTWEAVE_MODE || "readwrite",
    token: process.env.ZOTWEAVE_TOKEN || "",
    transport: "bridge", // "bridge" | "http"
    dshProfiles: null,
    uninstall: false,
    nodeBin: resolveStableNodeBin(),
    dshBin: resolveDshBin(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--target" && argv[i + 1]) {
      opts.targets.push(...argv[++i].split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
    } else if (a.startsWith("--target=")) {
      opts.targets.push(...a.slice("--target=".length).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
    } else if (a === "--url" && argv[i + 1]) {
      opts.url = argv[++i];
    } else if (a.startsWith("--url=")) {
      opts.url = a.slice("--url=".length);
    } else if (a === "--mode" && argv[i + 1]) {
      opts.mode = argv[++i];
    } else if (a === "--token" && argv[i + 1]) {
      opts.token = argv[++i];
    } else if (a === "--transport" && argv[i + 1]) {
      opts.transport = argv[++i];
    } else if (a === "--dsh-profile" && argv[i + 1]) {
      opts.dshProfiles = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (a === "--uninstall") {
      opts.uninstall = true;
    }
  }
  if (opts.targets.length === 0) {
    console.error("Usage: node scripts/install.mjs --target antigravity|dsh|codex|claude|all [--url URL] [--mode readwrite|readonly] [--dsh-profile headless,desktop] [--uninstall]");
    process.exit(1);
  }
  if (opts.targets.includes("all")) {
    opts.targets = ["antigravity", "dsh", "codex", "claude"];
  }
  if (!opts.dshProfiles) {
    opts.dshProfiles = detectExistingDshProfiles();
  }
  return opts;
}

function copyDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
      if (entry.name.endsWith(".mjs")) {
        fs.chmodSync(dstPath, 0o755);
      }
    }
  }
}

function replaceManagedBlock(content, startMarker, endMarker, replacementBlock) {
  const escapedStart = startMarker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = endMarker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\n?${escapedStart}[\\s\\S]*?${escapedEnd}\\n?`, "g");
  const cleaned = content.replace(re, "\n").trimEnd();
  if (!replacementBlock) {
    return cleaned ? cleaned + "\n" : "";
  }
  return (cleaned ? cleaned + "\n\n" : "") + `${startMarker}\n${replacementBlock}\n${endMarker}\n`;
}

function installAntigravity(opts) {
  const targetDir = path.join(home, ".gemini/config/plugins/zotweave");
  if (opts.uninstall) {
    fs.rmSync(targetDir, { recursive: true, force: true });
    console.log(`[antigravity] Removed ${targetDir}`);
    return;
  }

  copyDir(path.join(root, "plugins/antigravity"), targetDir);
  const env = {
    ZOTWEAVE_URL: opts.url,
    ZOTWEAVE_MODE: opts.mode,
  };
  if (opts.token) env.ZOTWEAVE_TOKEN = opts.token;

  const mcpConfig =
    opts.transport === "http"
      ? {
          mcpServers: {
            zotweave: {
              url: opts.url,
            },
          },
        }
      : {
          mcpServers: {
            zotweave: {
              command: opts.nodeBin,
              args: [
                "${PLUGIN_ROOT}/bridge/zotweave-mcp-bridge.mjs",
                "--enable-ui",
                "--data-dir=${PLUGIN_DATA}",
              ],
              env,
            },
          },
        };

  fs.writeFileSync(path.join(targetDir, "mcp_config.json"), JSON.stringify(mcpConfig, null, 2) + "\n");
  console.log(`[antigravity] Installed native plugin to ${targetDir} (transport=${opts.transport})`);
}

function installCodex(opts) {
  const skillDir = path.join(home, ".codex/skills/zotweave");
  const bridgeDir = path.join(home, ".codex/zotweave-bridge");
  const configPath = path.join(home, ".codex/config.toml");
  const startMarker = "# >>> zotweave-managed >>>";
  const endMarker = "# <<< zotweave-managed <<<";

  if (opts.uninstall) {
    fs.rmSync(skillDir, { recursive: true, force: true });
    fs.rmSync(bridgeDir, { recursive: true, force: true });
    if (fs.existsSync(configPath)) {
      const existing = fs.readFileSync(configPath, "utf8");
      fs.writeFileSync(configPath, replaceManagedBlock(existing, startMarker, endMarker, ""));
    }
    console.log(`[codex] Removed ZotWeave skill, bridge, and config.toml section.`);
    return;
  }

  // 1. Install Skill + openai.yaml
  copyDir(path.join(root, "plugins/codex/skills/zotweave"), skillDir);
  // 2. Install standalone bridge copy
  copyDir(path.join(root, "plugins/codex/bridge"), bridgeDir);

  // 3. Register [mcp_servers.zotweave] in ~/.codex/config.toml safely
  const bridgeScript = path.join(bridgeDir, "zotweave-mcp-bridge.mjs");
  const tomlLines = [
    "[mcp_servers.zotweave]",
    `command = ${JSON.stringify(opts.nodeBin)}`,
    `args = [${JSON.stringify(bridgeScript)}]`,
    "startup_timeout_sec = 30",
    "",
    "[mcp_servers.zotweave.env]",
    `ZOTWEAVE_URL = ${JSON.stringify(opts.url)}`,
    `ZOTWEAVE_MODE = ${JSON.stringify(opts.mode)}`,
  ];
  if (opts.token) {
    tomlLines.push(`ZOTWEAVE_TOKEN = ${JSON.stringify(opts.token)}`);
  }

  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const existing = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : "";
  fs.writeFileSync(configPath, replaceManagedBlock(existing, startMarker, endMarker, tomlLines.join("\n")));
  console.log(`[codex] Installed skill to ${skillDir} and registered [mcp_servers.zotweave] in ${configPath}`);
}

function installDsh(opts) {
  const pkgDir = path.join(root, "packages/dsh-zotweave");
  const startMarker = "# >>> zotweave-managed >>>";
  const endMarker = "# <<< zotweave-managed <<<";
  const isCustomConfig =
    opts.url !== "http://127.0.0.1:23121/mcp" || opts.mode !== "readwrite" || Boolean(opts.token);

  for (const profile of opts.dshProfiles) {
    const profileDir = path.join(home, ".dsh/profiles", profile);
    const profilePkgPath = path.join(profileDir, "package.json");
    const patchPath = path.join(profileDir, "cordis.patch.yml");
    const nodeModulesTarget = path.join(profileDir, "node_modules/dsh-zotweave");

    if (!fs.existsSync(profileDir) || !fs.existsSync(profilePkgPath)) {
      console.warn(`[dsh] Profile directory does not exist, skipping: ${profileDir}`);
      continue;
    }

    if (opts.uninstall) {
      try {
        execFileSync(opts.dshBin, ["plugin", "--profile", profile, "remove", "dsh-zotweave"], {
          stdio: "inherit",
        });
      } catch {
        // Ignore if not managed by pnpm yet
      }
      fs.rmSync(nodeModulesTarget, { recursive: true, force: true });

      const profilePkg = JSON.parse(fs.readFileSync(profilePkgPath, "utf8"));
      if (Array.isArray(profilePkg?.dsh?.profile?.bundles)) {
        profilePkg.dsh.profile.bundles = profilePkg.dsh.profile.bundles.filter((b) => b !== "dsh-zotweave");
        fs.writeFileSync(profilePkgPath, JSON.stringify(profilePkg, null, 2) + "\n");
      }

      if (fs.existsSync(patchPath)) {
        const existing = fs.readFileSync(patchPath, "utf8");
        fs.writeFileSync(patchPath, replaceManagedBlock(existing, startMarker, endMarker, ""));
      }
      console.log(`[dsh:${profile}] Uninstalled dsh-zotweave bundle plugin.`);
      continue;
    }

    // Remove legacy unmanaged node_modules/dsh-zotweave directory before official pnpm add
    const prePkg = JSON.parse(fs.readFileSync(profilePkgPath, "utf8"));
    if (!prePkg?.dependencies?.["dsh-zotweave"] && fs.existsSync(nodeModulesTarget)) {
      fs.rmSync(nodeModulesTarget, { recursive: true, force: true });
    }

    // Install as an official DSH bundle plugin via `dsh plugin --profile <name> add file:<pkgDir>`
    execFileSync(opts.dshBin, ["plugin", "--profile", profile, "add", `file:${pkgDir}`], {
      stdio: "inherit",
    });

    // Enable the bundle in profile package.json (`dsh.profile.bundles`)
    const profilePkg = JSON.parse(fs.readFileSync(profilePkgPath, "utf8"));
    profilePkg.dsh ??= {};
    profilePkg.dsh.profile ??= {};
    if (!Array.isArray(profilePkg.dsh.profile.bundles)) {
      profilePkg.dsh.profile.bundles = [];
    }
    if (!profilePkg.dsh.profile.bundles.includes("dsh-zotweave")) {
      profilePkg.dsh.profile.bundles.push("dsh-zotweave");
      fs.writeFileSync(profilePkgPath, JSON.stringify(profilePkg, null, 2) + "\n");
    }

    // Migrate away from legacy `- insert:` block (bundle's own cordis.patch.yml now inserts `id: zotweave`).
    // Only write an id-targeted override when non-default URL/mode/token was explicitly supplied.
    const existingPatch = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, "utf8") : "";
    let overrideBlock = "";
    if (isCustomConfig) {
      const yamlLines = [
        "- id: zotweave",
        '  name: "dsh-zotweave"',
        "  config:",
        `    endpoint: ${JSON.stringify(opts.url)}`,
        `    mode: ${JSON.stringify(opts.mode)}`,
      ];
      if (opts.token) {
        yamlLines.push(`    token: ${JSON.stringify(opts.token)}`);
      }
      overrideBlock = yamlLines.join("\n");
    }
    if (existingPatch || overrideBlock) {
      fs.writeFileSync(patchPath, replaceManagedBlock(existingPatch, startMarker, endMarker, overrideBlock));
    }

    console.log(`[dsh:${profile}] Installed & enabled official DSH bundle plugin 'dsh-zotweave'`);
  }
}

function installClaude(opts) {
  const skillDir = path.join(home, ".claude/skills/zotweave");
  const bridgeDir = path.join(home, ".claude/zotweave-bridge");

  if (opts.uninstall) {
    fs.rmSync(skillDir, { recursive: true, force: true });
    fs.rmSync(bridgeDir, { recursive: true, force: true });
    try {
      execFileSync("claude", ["mcp", "remove", "zotweave"], { stdio: "inherit" });
    } catch {
      // Ignore if not registered
    }
    console.log(`[claude] Removed ZotWeave skill and bridge.`);
    return;
  }

  copyDir(path.join(root, "plugins/claude/skills/zotweave"), skillDir);
  copyDir(path.join(root, "plugins/claude/bridge"), bridgeDir);
  const bridgeScript = path.join(bridgeDir, "zotweave-mcp-bridge.mjs");

  try {
    const envArgs = ["-e", `ZOTWEAVE_URL=${opts.url}`, "-e", `ZOTWEAVE_MODE=${opts.mode}`];
    if (opts.token) envArgs.push("-e", `ZOTWEAVE_TOKEN=${opts.token}`);
    execFileSync("claude", ["mcp", "add", "--scope", "user", "zotweave", ...envArgs, "--", opts.nodeBin, bridgeScript], {
      stdio: "inherit",
    });
    console.log(`[claude] Installed skill to ${skillDir} and registered MCP server 'zotweave'.`);
  } catch (err) {
    console.warn(`[claude] Copied skill to ${skillDir}, but 'claude mcp add' failed: ${err.message}`);
    console.log(`Manual command: claude mcp add --scope user zotweave -e ZOTWEAVE_URL=${opts.url} -- ${opts.nodeBin} ${bridgeScript}`);
  }
}

const opts = parseArgs(process.argv.slice(2));
// Always sync shared assets first when installing
if (!opts.uninstall) {
  execFileSync(process.execPath, [path.join(root, "scripts/sync.mjs")], { stdio: "inherit" });
}

for (const target of opts.targets) {
  if (target === "antigravity") installAntigravity(opts);
  else if (target === "codex") installCodex(opts);
  else if (target === "dsh") installDsh(opts);
  else if (target === "claude") installClaude(opts);
  else {
    console.warn(`Unknown target '${target}', skipping.`);
  }
}
