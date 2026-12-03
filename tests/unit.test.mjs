import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { renderLaunchdPlist } from "../scripts/embed-service.mjs";
import { EmbeddingClient, resolveEmbeddingEndpoint } from "../zotero-plugin/src/semantic/embedding-client.ts";
import {
  buildBudgetedChunks,
  buildPdfTextSignature,
  chunkText,
  cosineSimilarityInt8,
  detectLang,
  isDuplicatePdfSignature,
  isSupplementaryPdf,
  l2Normalize,
  quantizeInt8,
  rrfFuse,
  stripReferencesSection,
} from "../zotero-plugin/src/semantic/math.ts";
import { McpHttpHandler } from "../zotero-plugin/src/server/mcp-handler.ts";
import { resolveContentLimits } from "../zotero-plugin/src/types.ts";
import { computeRelevanceScore, extractSnippets } from "../zotero-plugin/src/utils/formatters.ts";
import { htmlToPlainText, markdownToZoteroHtml } from "../zotero-plugin/src/utils/markdown.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("zotero-plugin/manifest.json satisfies Zotero 7-10 mandatory extension fields", () => {
  const manifestPath = path.resolve(__dirname, "../zotero-plugin/manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.manifest_version, 2);
  assert.ok(manifest.applications?.zotero?.id, "applications.zotero.id is required by Zotero");
  assert.match(
    String(manifest.applications?.zotero?.update_url || ""),
    /^https:\/\//,
    "applications.zotero.update_url is required by Zotero 7-10 Extension.sys.mjs"
  );
  assert.ok(manifest.applications?.zotero?.strict_min_version, "strict_min_version required");
  assert.ok(manifest.applications?.zotero?.strict_max_version, "strict_max_version required");
  assert.ok(
    !String(manifest.applications.zotero.strict_min_version).includes("*"),
    "strict_min_version must not contain '*'"
  );
});

test("markdownToZoteroHtml converts headings, lists, code, links, tables and escapes HTML", () => {
  const md = [
    "# Paper Summary",
    "",
    "Key **finding** with `inline <tag>` and [link](https://example.com).",
    "",
    "- First point",
    "- Second *point*",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    "| AUC | 0.94 |",
    "",
    "```python",
    "x = 1 < 2",
    "```",
  ].join("\n");

  const html = markdownToZoteroHtml(md);
  assert.match(html, /^<div data-schema-version="9">/);
  assert.match(html, /<h1>Paper Summary<\/h1>/);
  assert.match(html, /<strong>finding<\/strong>/);
  assert.match(html, /<code>inline &lt;tag&gt;<\/code>/);
  assert.match(html, /<a href="https:\/\/example\.com">link<\/a>/);
  assert.match(html, /<ul><li>First point<\/li><li>Second <em>point<\/em><\/li><\/ul>/);
  assert.match(html, /<table><thead><tr><th>Metric<\/th><th>Value<\/th><\/tr><\/thead>/);
  assert.match(html, /<pre><code class="language-python">x = 1 &lt; 2<\/code><\/pre>/);

  const plain = htmlToPlainText(html);
  assert.match(plain, /Paper Summary/);
  assert.match(plain, /- First point/);
});

test("relevance scoring and snippet extraction rank exact matches higher", () => {
  const sExact = computeRelevanceScore(
    { title: "Attention Is All You Need", creators: ["Ashish Vaswani"], year: "2017" },
    "Attention Is All You Need"
  );
  const sPartial = computeRelevanceScore(
    { title: "Survey of Neural Models", abstract: "Discusses attention mechanisms briefly", year: "2020" },
    "Attention Is All You Need"
  );
  assert.ok(sExact > sPartial);

  const snippets = extractSnippets(
    "Introduction text. Here we propose a novel transformer attention architecture for clinical triage. Conclusion text.",
    "transformer attention",
    2,
    40
  );
  assert.equal(snippets.length, 1);
  assert.match(snippets[0], /transformer attention/i);
});

test("McpHttpHandler enforces MCP 2025-03-26 Streamable HTTP, security, and readonly/trash guards", async () => {
  let config = {
    enabled: true,
    port: 23121,
    mode: "readwrite",
    allowTrash: false,
    authToken: "secret-token",
    maxContentChars: 24000,
    debug: false,
  };

  const tools = [
    {
      name: "zotweave_search",
      description: "Search",
      category: "search",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { type: "object", properties: {} },
      async handler(args) {
        return { echoed: args.query };
      },
    },
    {
      name: "zotweave_upsert_note",
      description: "Write note",
      category: "write",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: { type: "object", properties: {} },
      async handler() {
        return { ok: true };
      },
    },
    {
      name: "zotweave_trash_items",
      description: "Trash",
      category: "trash",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: { type: "object", properties: {} },
      async handler() {
        return { trashed: true };
      },
    },
  ];

  const handler = new McpHttpHandler({
    pluginVersion: "0.1.0",
    getConfig: () => config,
    getTools: () => tools,
    getHealth: async () => ({ zoteroVersion: "10.0.9", librariesCount: 3 }),
  });

  // 1. DNS rebinding host rejection
  const badHost = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "evil.example.com" },
    body: "{}",
  });
  assert.equal(badHost.status, 403);

  // 2. Bearer auth rejection
  const unauth = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "127.0.0.1:23121" },
    body: "{}",
  });
  assert.equal(unauth.status, 401);

  const authHeaders = {
    host: "127.0.0.1:23121",
    authorization: "Bearer secret-token",
  };

  // 3. GET /mcp -> strict 405
  const getMcp = await handler.handleHttp({
    method: "GET",
    path: "/mcp",
    queryString: "",
    headers: authHeaders,
    body: "",
  });
  assert.equal(getMcp.status, 405);
  assert.equal(getMcp.headers["Allow"], "POST, DELETE");

  // 4. initialize -> 200 with negotiated 2025-03-26 & Mcp-Session-Id
  const initRes = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: authHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    }),
  });
  assert.equal(initRes.status, 200);
  const sid = initRes.headers["Mcp-Session-Id"];
  assert.ok(sid && sid.startsWith("zw-"));
  const initJson = JSON.parse(initRes.body);
  assert.equal(initJson.result.protocolVersion, "2025-03-26");

  // 5. notifications/initialized -> 202 Accepted empty body
  const notifRes = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  });
  assert.equal(notifRes.status, 202);
  assert.equal(notifRes.body, "");

  // 6. Trash blocked when allowTrash=false
  const trashBlocked = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "zotweave_trash_items", arguments: {} },
    }),
  });
  assert.equal(JSON.parse(trashBlocked.body).result.isError, true);

  // 7. Write blocked in readonly mode
  config = { ...config, mode: "readonly" };
  const writeBlocked = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "zotweave_upsert_note", arguments: {} },
    }),
  });
  assert.equal(JSON.parse(writeBlocked.body).result.isError, true);

  // 8. DELETE /mcp cleans up session
  const delRes = await handler.handleHttp({
    method: "DELETE",
    path: "/mcp",
    queryString: "",
    headers: { ...authHeaders, "mcp-session-id": sid },
    body: "",
  });
  assert.equal(delRes.status, 204);
  assert.equal(handler.getSessionCount(), 0);
});

test("Remote access Host/Token enforcement and content presets", async () => {
  // Content presets
  const baseCfg = {
    enabled: true,
    port: 23121,
    allowRemote: true,
    requireAuthForRemote: true,
    mode: "readwrite",
    allowTrash: false,
    authToken: "",
    debug: false,
    contentPreset: "minimal",
    maxContentChars: 9999,
    defaultSearchLimit: 22,
    maxAttachments: 7,
    maxNotes: 6,
    maxAnnotations: 33,
    includeWebpageSnapshots: false,
    includeMetadata: true,
    compressWhitespace: true,
  };
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "minimal" }).maxContentChars, 1500);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "preview" }).maxContentChars, 4000);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "standard" }).maxContentChars, 12000);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "complete" }).maxContentChars, 60000);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "custom" }).maxContentChars, 9999);
  assert.equal(resolveContentLimits({ ...baseCfg, contentPreset: "custom" }).defaultSearchLimit, 22);

  let cfg = { ...baseCfg };
  const handler = new McpHttpHandler({
    pluginVersion: "0.1.0",
    getConfig: () => cfg,
    getTools: () => [],
    getHealth: async () => ({}),
  });

  // Remote Host without configured token must be rejected when requireAuthForRemote=true
  const noTok = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "192.168.1.42:23121" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  assert.equal(noTok.status, 401);

  // Remote Host with valid Bearer token succeeds
  cfg = { ...cfg, authToken: "lan-secret" };
  const okRemote = await handler.handleHttp({
    method: "POST",
    path: "/mcp",
    queryString: "",
    headers: { host: "192.168.1.42:23121", authorization: "Bearer lan-secret" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  assert.equal(okRemote.status, 200);
});

test("Int8 vector quantization preserves cosine similarity within <0.5% and chunker handles EN/ZH + RRF", () => {
  const dims = 256;
  const v1 = Array.from({ length: dims }, (_, i) => Math.sin(i * 0.13) + Math.cos(i * 0.07));
  const v2 = Array.from({ length: dims }, (_, i) => Math.sin(i * 0.13 + 0.2) + Math.cos(i * 0.07));
  const v3 = Array.from({ length: dims }, (_, i) => -v1[i]);

  const u1 = l2Normalize(v1);
  const u2 = l2Normalize(v2);
  let exactDot = 0;
  for (let i = 0; i < dims; i += 1) exactDot += u1[i] * u2[i];

  const q2 = quantizeInt8(v2);
  const q3 = quantizeInt8(v3);
  assert.equal(q2.bytes.byteLength, dims);

  const approxSim = cosineSimilarityInt8(u1, q2.bytes, q2.scale);
  assert.ok(Math.abs(approxSim - exactDot) < 0.005, `Expected drift <0.005, got ${Math.abs(approxSim - exactDot)}`);

  const oppSim = cosineSimilarityInt8(u1, q3.bytes, q3.scale);
  assert.ok(oppSim < -0.99);

  // Chunker + language detection
  const zhText = "临床病理大模型在多中心队列中展现了强大的泛化能力。".repeat(30);
  const zhChunks = chunkText(zhText, 240, 40, 10);
  assert.ok(zhChunks.length >= 2);
  assert.equal(detectLang(zhChunks[0]), "zh");
  assert.equal(detectLang("Foundation models in computational pathology enable 100 clinical tasks."), "en");

  // RRF fusion boosts items appearing in both semantic and lexical rankings
  const fused = rrfFuse(["A", "B", "C"], ["C", "D", "A"]);
  assert.equal(fused[0].itemKey, "A");
  assert.equal(fused[1].itemKey, "C");
});

test("EmbeddingClient resolves OpenAI/Ollama/LAN endpoints, tracks usage, and handles auth errors", async () => {
  assert.deepEqual(resolveEmbeddingEndpoint("https://api.openai.com/v1"), {
    url: "https://api.openai.com/v1/embeddings",
    dialect: "openai",
  });
  assert.deepEqual(resolveEmbeddingEndpoint("http://192.168.10.3:11434/api"), {
    url: "http://192.168.10.3:11434/api/embed",
    dialect: "ollama",
  });
  assert.deepEqual(resolveEmbeddingEndpoint("http://127.0.0.1:11434/v1/embeddings"), {
    url: "http://127.0.0.1:11434/v1/embeddings",
    dialect: "openai",
  });

  // Local mock embedding server
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const auth = req.headers["authorization"] || "";
      if (auth === "Bearer bad-key") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid API key" }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const inputs = Array.isArray(body.input) ? body.input : [body.input];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: inputs.map((_, idx) => ({ index: idx, embedding: [0.6, 0.8, 0.0, 0.0] })),
          usage: { total_tokens: inputs.length * 10 },
        })
      );
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = server.address().port;
    const baseCfg = {
      enabled: true,
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "",
      model: "bge-m3",
      dimensions: 0,
      timeoutSec: 10,
      batchSize: 8,
      rateLimitRpm: 0,
      rateLimitTpm: 0,
      costPerMillionTokens: 1.0,
      autoUpdateIndex: true,
      chunkChars: 700,
      chunkOverlap: 100,
      maxChunksPerItem: 24,
      indexDbPath: "",
      hybridSearchDefault: true,
    };

    const client = new EmbeddingClient(() => baseCfg);
    const okTest = await client.testConnection();
    assert.equal(okTest.ok, true);
    assert.equal(okTest.dimensions, 4);

    const usage = client.getUsageStats();
    assert.equal(usage.totalRequests, 1);
    assert.equal(usage.totalTokens, 10);

    const failTest = await client.testConnection({ apiKey: "bad-key" });
    assert.equal(failTest.ok, false);
    assert.equal(failTest.errorKind, "auth");

    const reset = client.resetUsageStats();
    assert.equal(reset.totalTokens, 0);
  } finally {
    server.close();
  }
});

test("preferences.xhtml and preferences.js have valid XML style block, DOM IDs, and EN/ZH i18n parity", () => {
  const xhtml = fs.readFileSync(
    path.resolve(__dirname, "../zotero-plugin/content/preferences.xhtml"),
    "utf8"
  );
  const js = fs.readFileSync(
    path.resolve(__dirname, "../zotero-plugin/content/preferences.js"),
    "utf8"
  );

  // <html:style> inside XHTML/XUL must not contain raw XML-unsafe characters (<, >, &)
  const styleMatch = xhtml.match(/<html:style>([\s\S]*?)<\/html:style>/);
  assert.ok(styleMatch, "preferences.xhtml must contain <html:style>");
  assert.doesNotMatch(styleMatch[1], /[&<>]/, "Unescaped XML character inside <html:style>");

  // Preset cards must not use <html:button> (Zotero XUL overrides button height)
  assert.doesNotMatch(xhtml, /<html:button[^>]*zw-preset-card/);

  // Every byId("...") referenced in preferences.js must exist in preferences.xhtml
  const xhtmlIds = new Set([...xhtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const jsIds = [...new Set([...js.matchAll(/byId\("([^"]+)"\)/g)].map((m) => m[1]))];
  const missingIds = jsIds.filter((id) => !xhtmlIds.has(id));
  assert.deepEqual(missingIds, [], `Missing DOM IDs in preferences.xhtml: ${missingIds.join(", ")}`);

  // Every data-i18n key must exist in both I18N.en and I18N.zh
  const i18nKeys = [...new Set([...xhtml.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]))];
  const enBlock = js.match(/en:\s*\{([\s\S]*?)\n    \},/)?.[1] || "";
  const zhBlock = js.match(/zh:\s*\{([\s\S]*?)\n    \},/)?.[1] || "";
  const enKeys = new Set([...enBlock.matchAll(/^\s*([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  const zhKeys = new Set([...zhBlock.matchAll(/^\s*([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  assert.deepEqual(i18nKeys.filter((k) => !enKeys.has(k)), [], "Missing EN i18n keys");
  assert.deepEqual(i18nKeys.filter((k) => !zhKeys.has(k)), [], "Missing ZH i18n keys");
});

test("stripReferencesSection removes citation tails while preserving Methods/Appendix and avoiding false positives", () => {
  const body = "Computational pathology foundation models generalize across diverse cohorts. ".repeat(60);
  const refs = "1. Smith et al. (2023) Deep learning in histopathology. Nature Medicine.\n".repeat(20);

  // 1. Standard paper with trailing References
  const standardPaper = `${body}\n\nConclusion\nOur model improves survival prediction.\n\nReferences\n${refs}`;
  const strippedStd = stripReferencesSection(standardPaper);
  assert.match(strippedStd, /Our model improves survival prediction\./);
  assert.doesNotMatch(strippedStd, /Smith et al\. \(2023\)/);

  // 2. Nature-style paper: Main text -> References -> Methods -> References
  const methods = "Online dataset preprocessing and slide tiling at 20x magnification. ".repeat(40);
  const naturePaper = `${body}\n\nReferences\n${refs}\nMethods\n${methods}\n\nReferences\n${refs}`;
  const strippedNature = stripReferencesSection(naturePaper);
  assert.match(strippedNature, /Computational pathology foundation models/);
  assert.match(strippedNature, /Online dataset preprocessing and slide tiling/);
  assert.doesNotMatch(strippedNature, /Smith et al\. \(2023\)/);

  // 3. Chinese paper with 参考文献
  const zhBody = "多中心临床队列研究验证了病理大模型在预后预测中的稳定性与泛化能力。".repeat(90);
  const zhRefs = "[1] 张三, 李四. 医学人工智能进展. 中华医学杂志, 2024.\n".repeat(20);
  const strippedZh = stripReferencesSection(`${zhBody}\n\n参考文献\n${zhRefs}`);
  assert.match(strippedZh, /多中心临床队列研究/);
  assert.doesNotMatch(strippedZh, /中华医学杂志/);

  // 4. Guard against short notes or early TOC mentions
  const shortNote = "Short reading note.\nReferences\n1. A paper.";
  assert.equal(stripReferencesSection(shortNote), shortNote);

  const earlyHeading = `Table of Contents\nReferences\n${body}`;
  assert.equal(stripReferencesSection(earlyHeading), earlyHeading);

  // 5. Raised chunkText defaults and cap (>100 allowed up to 200)
  const huge = "Sentence with clinical insight and genomic biomarker evidence. ".repeat(2500);
  const defaultChunks = chunkText(huge);
  assert.equal(defaultChunks.length, 50);
  const wideChunks = chunkText(huge, 700, 100, 140);
  assert.equal(wideChunks.length, 140);
});

test("renderLaunchdPlist produces valid escaped macOS launchd XML with configured args", () => {
  const xml = renderLaunchdPlist({
    pythonBin: "/opt/conda/bin/python3",
    scriptPath: "/Users/test/zotweave/scripts/local-embed-server.py",
    workingDir: "/Users/test/zotweave",
    model: "BAAI/bge-m3",
    port: 11435,
    idleUnload: 600,
  });
  assert.match(xml, /<string>dev\.suool\.zotweave\.embed<\/string>/);
  assert.match(xml, /<string>\/opt\/conda\/bin\/python3<\/string>/);
  assert.match(xml, /<string>11435<\/string>/);
  assert.match(xml, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(xml, /<key>KeepAlive<\/key>\s*<true\/>/);

  // Default prefs.js uses updated 1200 / 150 / 50 chunking defaults
  const prefs = fs.readFileSync(path.resolve(__dirname, "../zotero-plugin/prefs.js"), "utf8");
  assert.match(prefs, /pref\("extensions\.zotweave\.indexChunkChars",\s*1200\);/);
  assert.match(prefs, /pref\("extensions\.zotweave\.indexChunkOverlap",\s*150\);/);
  assert.match(prefs, /pref\("extensions\.zotweave\.indexMaxChunksPerItem",\s*50\);/);
});

test("multi-PDF supplementary classification, deduplication, and budgeted chunking", () => {
  // Real publisher supplementary PDF names
  for (const name of [
    "41746_2025_2027_MOESM1_ESM.pdf",
    "science.aec6129_sm.pdf",
    "mmc1.pdf",
    "mmc2.pdf",
    "poi240002supp1_prod_1711576728.17775.pdf",
    "djab215_supplementary_data.pdf",
    "10.1038s41746-026-02684-5-si.pdf",
    "DS_JCO.21.02010.pdf",
    "论文补充材料.pdf",
  ]) {
    assert.equal(isSupplementaryPdf(name), true, `Expected supplementary: ${name}`);
  }
  assert.equal(isSupplementaryPdf("file123.pdf", "Supplementary Information"), true);

  // Main paper PDF names must NOT trigger false positives
  for (const name of [
    "s41591-025-03916-z.pdf",
    "1-s2.0-S1361841526004214-main.pdf",
    "science.aec6129.pdf",
    "Decision support system for pathology.pdf",
    "Immune suppression in smart cohorts.pdf",
    "Yan 等 - 2025 - PathOrchestra.pdf",
  ]) {
    assert.equal(isSupplementaryPdf(name, "Full Text PDF"), false, `Unexpected false positive: ${name}`);
  }

  // Deduplication detects duplicate copies while keeping distinct supplementary PDF
  const mainBody = "Main paper content describing multi-center computational pathology validation. ".repeat(400);
  const suppBody = "Supplementary table S1 cohort demographics and ablation hyperparameter grids. ".repeat(350);
  const sigMain1 = buildPdfTextSignature(mainBody);
  const sigMain2 = buildPdfTextSignature(`  ${mainBody}\n`);
  const sigSupp = buildPdfTextSignature(suppBody);
  assert.equal(isDuplicatePdfSignature(sigMain2, [sigMain1]), true);
  assert.equal(isDuplicatePdfSignature(sigSupp, [sigMain1]), false);

  // Case 1: Both main and supp are long -> supp gets guaranteed reserve (~25%) with attachmentKey tag
  const bothLong = buildBudgetedChunks({
    headerText: "Title: PathOrchestra\nAbstract: Foundation model.\n\nNotes:\nKey highlight.",
    pdfs: [
      { label: "main.pdf", attachmentKey: "MAIN1", isSupplementary: false, text: mainBody.repeat(3) },
      { label: "41746_MOESM1_ESM.pdf", attachmentKey: "SUPP1", isSupplementary: true, text: suppBody.repeat(3) },
    ],
    chunkChars: 1200,
    overlap: 150,
    maxChunks: 50,
  });
  assert.equal(bothLong.length, 50);
  const suppChunks1 = bothLong.filter((c) => c.startsWith("[Supplementary: 41746_MOESM1_ESM.pdf | attachmentKey=SUPP1]"));
  assert.ok(suppChunks1.length >= 10 && suppChunks1.length <= 15, `Expected ~12 supp chunks, got ${suppChunks1.length}`);

  // Case 2: Short main + long supp -> unused main budget flows to supp
  const shortMain = buildBudgetedChunks({
    headerText: "Title: Short Paper",
    pdfs: [
      { label: "main.pdf", attachmentKey: "MAIN2", isSupplementary: false, text: "Brief report. ".repeat(150) },
      { label: "mmc1.pdf", attachmentKey: "SUPP2", isSupplementary: true, text: suppBody.repeat(3) },
    ],
    chunkChars: 1200,
    overlap: 150,
    maxChunks: 40,
  });
  assert.equal(shortMain.length, 40);
  const suppChunks2 = shortMain.filter((c) => c.startsWith("[Supplementary: mmc1.pdf | attachmentKey=SUPP2]"));
  assert.ok(suppChunks2.length >= 30, `Expected unused main quota to flow to supp, got ${suppChunks2.length}`);

  // Case 3: Long main + short supp -> unused supp reserve flows back to main
  const shortSupp = buildBudgetedChunks({
    headerText: "Title: Long Paper",
    pdfs: [
      { label: "main.pdf", attachmentKey: "MAIN3", isSupplementary: false, text: mainBody.repeat(3) },
      { label: "mmc1.pdf", attachmentKey: "SUPP3", isSupplementary: true, text: "Short supplementary note with cohort count N=120." },
    ],
    chunkChars: 1200,
    overlap: 150,
    maxChunks: 40,
  });
  assert.equal(shortSupp.length, 40);
  const suppChunks3 = shortSupp.filter((c) => c.startsWith("[Supplementary:"));
  assert.equal(suppChunks3.length, 1);
});
