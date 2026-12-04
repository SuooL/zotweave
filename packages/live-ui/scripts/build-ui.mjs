#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const srcDir = path.join(pkgRoot, "src");
const distDir = path.join(pkgRoot, "dist");

fs.mkdirSync(distDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(srcDir, "app.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  write: false,
});

const js = result.outputFiles[0].text;
const template = fs.readFileSync(path.join(srcDir, "template.html"), "utf8");
const placeholder = "<!-- __APP_SCRIPT__ -->";
if (!template.includes(placeholder)) {
  throw new Error("template.html missing __APP_SCRIPT__ placeholder");
}

// Escape </script> so inline script cannot terminate prematurely, and use replacer fn to avoid $& expansion.
const safeJs = js.replace(/<\/script>/gi, "<\\/script>");
const html = template.replace(placeholder, () => `<script>\n${safeJs}\n</script>`);
const outPath = path.join(distDir, "app.html");
fs.writeFileSync(outPath, html, "utf8");

console.log(`Built ZotWeave Live UI: ${outPath} (${(Buffer.byteLength(html, "utf8") / 1024).toFixed(1)} KiB)`);
