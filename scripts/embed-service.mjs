#!/usr/bin/env node
/**
 * Manage the macOS launchd LaunchAgent for ZotWeave's local Apple MPS embedding server
 * (scripts/local-embed-server.py). Supports install, uninstall, status, and print-plist.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const serverScript = path.join(repoRoot, "scripts", "local-embed-server.py");

export const LAUNCHD_LABEL = "dev.suool.zotweave.embed";

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function renderLaunchdPlist(opts) {
  const {
    label = LAUNCHD_LABEL,
    pythonBin,
    scriptPath = serverScript,
    workingDir = repoRoot,
    model = "BAAI/bge-m3",
    host = "127.0.0.1",
    port = 11435,
    idleUnload = 600,
    maxLength = 1024,
    batchSize = 32,
    logPath = path.join(os.homedir(), "Library/Logs/zotweave-embed.log"),
    errLogPath = path.join(os.homedir(), "Library/Logs/zotweave-embed.err.log"),
  } = opts;

  const programArgs = [
    pythonBin,
    scriptPath,
    "--model",
    model,
    "--host",
    host,
    "--port",
    String(port),
    "--idle-unload",
    String(idleUnload),
    "--max-length",
    String(maxLength),
    "--batch-size",
    String(batchSize),
  ];

  const argLines = programArgs.map((a) => `    <string>${escapeXml(a)}</string>`).join("\n");
  const envPath = `${path.dirname(pythonBin)}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${argLines}
  </array>
  <key>WorkingDirectory</key>
  <string>${escapeXml(workingDir)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>${escapeXml(logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(errLogPath)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${escapeXml(envPath)}</string>
    <key>PYTORCH_ENABLE_MPS_FALLBACK</key>
    <string>1</string>
  </dict>
</dict>
</plist>
`;
}

function parseArgs(argv) {
  const cmd = argv[0] || "status";
  const opts = {
    model: process.env.ZOTWEAVE_EMBED_MODEL || "BAAI/bge-m3",
    host: process.env.ZOTWEAVE_EMBED_HOST || "127.0.0.1",
    port: Number(process.env.ZOTWEAVE_EMBED_PORT || 11435),
    idleUnload: Number(process.env.ZOTWEAVE_EMBED_IDLE_UNLOAD || 600),
    maxLength: Number(process.env.ZOTWEAVE_EMBED_MAX_LENGTH || 1024),
    batchSize: Number(process.env.ZOTWEAVE_EMBED_BATCH_SIZE || 32),
    python: process.env.ZOTWEAVE_PYTHON || "",
    replaceExisting: false,
  };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--model" && argv[i + 1]) opts.model = argv[++i];
    else if (a === "--host" && argv[i + 1]) opts.host = argv[++i];
    else if (a === "--port" && argv[i + 1]) opts.port = Number(argv[++i]);
    else if (a === "--idle-unload" && argv[i + 1]) opts.idleUnload = Number(argv[++i]);
    else if (a === "--max-length" && argv[i + 1]) opts.maxLength = Number(argv[++i]);
    else if (a === "--batch-size" && argv[i + 1]) opts.batchSize = Number(argv[++i]);
    else if (a === "--python" && argv[i + 1]) opts.python = argv[++i];
    else if (a === "--replace-existing") opts.replaceExisting = true;
  }
  return { cmd, opts };
}

function canImportEmbedDeps(pyBin) {
  try {
    execFileSync(pyBin, ["-c", "import torch, transformers, fastapi, uvicorn"], {
      stdio: "ignore",
      timeout: 15000,
    });
    return true;
  } catch {
    return false;
  }
}

function detectPython(requested) {
  const home = os.homedir();
  const candidates = [];
  if (requested) candidates.push(requested);
  for (const cand of [
    path.join(home, "miniconda3/bin/python3"),
    path.join(home, "miniforge3/bin/python3"),
    path.join(home, "anaconda3/bin/python3"),
    "/opt/homebrew/bin/python3",
    "/usr/local/bin/python3",
  ]) {
    if (fs.existsSync(cand)) candidates.push(cand);
  }
  try {
    const whichPy = execFileSync("which", ["python3"], { encoding: "utf8" }).trim();
    if (whichPy) candidates.push(whichPy);
  } catch {
    // Ignore
  }

  const seen = new Set();
  for (const py of candidates) {
    const resolved = fs.existsSync(py) ? fs.realpathSync(py) : py;
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    if (canImportEmbedDeps(resolved)) return resolved;
  }
  throw new Error(
    "Could not find a python3 with torch, transformers, fastapi, and uvicorn installed. Pass --python /path/to/python3."
  );
}

function getListeningPids(port) {
  try {
    const out = execFileSync("lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out
      .split(/\s+/)
      .map((s) => parseInt(s, 10))
      .filter((n) => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  const home = os.homedir();
  const plistPath = path.join(home, "Library/LaunchAgents", `${LAUNCHD_LABEL}.plist`);
  const logPath = path.join(home, "Library/Logs/zotweave-embed.log");
  const errLogPath = path.join(home, "Library/Logs/zotweave-embed.err.log");

  if (cmd === "print-plist") {
    const pythonBin = opts.python || detectPython("");
    process.stdout.write(renderLaunchdPlist({ ...opts, pythonBin, logPath, errLogPath }));
    return;
  }

  if (process.platform !== "darwin") {
    console.error("launchd service management is only supported on macOS (darwin).");
    process.exit(1);
  }

  const uid = process.getuid();
  const domainTarget = `gui/${uid}`;
  const serviceTarget = `${domainTarget}/${LAUNCHD_LABEL}`;

  if (cmd === "uninstall") {
    try {
      execFileSync("launchctl", ["bootout", serviceTarget], { stdio: "ignore" });
    } catch {
      // Ignore if not loaded
    }
    if (fs.existsSync(plistPath)) {
      fs.rmSync(plistPath);
      console.log(`Removed ${plistPath}`);
    } else {
      console.log(`Not installed (${plistPath} does not exist).`);
    }
    return;
  }

  if (cmd === "status") {
    const installed = fs.existsSync(plistPath);
    console.log(`Plist:     ${installed ? plistPath : "Not installed"}`);
    try {
      const out = execFileSync("launchctl", ["print", serviceTarget], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      const stateMatch = out.match(/state\s*=\s*(\S+)/);
      const pidMatch = out.match(/pid\s*=\s*(\d+)/);
      console.log(`launchd:   loaded (state=${stateMatch?.[1] || "unknown"}, pid=${pidMatch?.[1] || "none"})`);
    } catch {
      console.log("launchd:   not loaded");
    }
    const pids = getListeningPids(opts.port);
    console.log(`Port ${opts.port}: ${pids.length ? `LISTENING (pid ${pids.join(", ")})` : "not listening"}`);
    if (fs.existsSync(errLogPath)) {
      const errTail = fs.readFileSync(errLogPath, "utf8").trim().split("\n").slice(-5).join("\n");
      if (errTail) console.log(`Recent stderr:\n${errTail}`);
    }
    return;
  }

  if (cmd === "install") {
    const pythonBin = detectPython(opts.python);
    const plistXml = renderLaunchdPlist({ ...opts, pythonBin, logPath, errLogPath });
    fs.mkdirSync(path.dirname(plistPath), { recursive: true });
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(plistPath, plistXml, "utf8");

    try {
      execFileSync("launchctl", ["bootout", serviceTarget], { stdio: "ignore" });
    } catch {
      // Ignore if not previously loaded
    }

    const existingPids = getListeningPids(opts.port);
    if (existingPids.length > 0) {
      if (opts.replaceExisting) {
        for (const pid of existingPids) {
          try {
            process.kill(pid, "SIGTERM");
          } catch {
            // Ignore
          }
        }
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline && getListeningPids(opts.port).length > 0) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
        }
      } else {
        console.warn(
          `Warning: Port ${opts.port} is currently held by PID ${existingPids.join(", ")}. ` +
            `Re-run with --replace-existing to hand ownership to launchd.`
        );
      }
    }

    execFileSync("launchctl", ["bootstrap", domainTarget, plistPath], { stdio: "inherit" });
    execFileSync("launchctl", ["enable", serviceTarget], { stdio: "ignore" });

    const deadline = Date.now() + 5000;
    let listening = [];
    while (Date.now() < deadline) {
      listening = getListeningPids(opts.port);
      if (listening.length > 0) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
    }

    console.log(`Installed ZotWeave local embedding LaunchAgent:`);
    console.log(`  Label:   ${LAUNCHD_LABEL}`);
    console.log(`  Plist:   ${plistPath}`);
    console.log(`  Python:  ${pythonBin}`);
    console.log(`  Model:   ${opts.model} (idle unload ${opts.idleUnload}s)`);
    console.log(`  URL:     http://${opts.host}:${opts.port}/v1`);
    console.log(`  Status:  ${listening.length ? `LISTENING (pid ${listening.join(", ")})` : "starting — check logs"}`);
    console.log(`  Logs:    ${logPath}`);
    return;
  }

  console.error(`Unknown command '${cmd}'. Use: install | uninstall | status | print-plist`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main();
}
