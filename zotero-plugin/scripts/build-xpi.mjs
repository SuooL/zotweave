#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(pluginRoot, "..");
const buildDir = path.join(pluginRoot, "build");
const distDir = path.join(pluginRoot, "dist");

const manifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, "manifest.json"), "utf8"));
const version = manifest.version || "0.0.1";

fs.rmSync(buildDir, { recursive: true, force: true });
fs.mkdirSync(path.join(buildDir, "content"), { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

// 1. Bundle TypeScript plugin core into a single classic IIFE script loaded by bootstrap.js
await build({
  entryPoints: [path.join(pluginRoot, "src/index.ts")],
  bundle: true,
  format: "iife",
  platform: "neutral",
  target: ["firefox115"],
  outfile: path.join(buildDir, "content/zotweave.js"),
  sourcemap: false,
  minify: false,
  logLevel: "info",
});

// 2. Copy static plugin files
for (const file of ["manifest.json", "bootstrap.js", "prefs.js"]) {
  fs.copyFileSync(path.join(pluginRoot, file), path.join(buildDir, file));
}
for (const file of ["preferences.xhtml", "preferences.js"]) {
  fs.copyFileSync(path.join(pluginRoot, "content", file), path.join(buildDir, "content", file));
}
// Sync canonical logo SVG as content/icon.svg
const logoSrc = path.join(repoRoot, "shared/assets/logo.svg");
fs.copyFileSync(logoSrc, path.join(buildDir, "content/icon.svg"));
fs.copyFileSync(logoSrc, path.join(pluginRoot, "content/icon.svg"));

// 3. Package .xpi archive using system zip
const versionedXpi = path.join(distDir, `zotweave-${version}.xpi`);
const latestXpi = path.join(distDir, "zotweave.xpi");
for (const p of [versionedXpi, latestXpi]) {
  if (fs.existsSync(p)) fs.rmSync(p);
}

execFileSync("zip", ["-rq", versionedXpi, "."], { cwd: buildDir, stdio: "inherit" });
fs.copyFileSync(versionedXpi, latestXpi);

const stat = fs.statSync(versionedXpi);
console.log(`\nBuilt ZotWeave XPI:`);
console.log(`  - ${versionedXpi} (${(stat.size / 1024).toFixed(1)} KB)`);
console.log(`  - ${latestXpi}`);
