/* global Zotero, document, window, Components */

(function () {
  let activeClient = "antigravity";
  let activeTab = "server";
  let lang = typeof Zotero !== "undefined" && String(Zotero.locale || "").toLowerCase().startsWith("zh") ? "zh" : "en";
  let pollTimer = null;

  const PRESETS = {
    minimal: { maxContentChars: 1500, defaultSearchLimit: 8, maxAttachments: 3, maxNotes: 3, maxAnnotations: 15 },
    preview: { maxContentChars: 4000, defaultSearchLimit: 12, maxAttachments: 5, maxNotes: 5, maxAnnotations: 25 },
    standard: { maxContentChars: 12000, defaultSearchLimit: 15, maxAttachments: 10, maxNotes: 10, maxAnnotations: 50 },
    complete: { maxContentChars: 60000, defaultSearchLimit: 30, maxAttachments: 50, maxNotes: 50, maxAnnotations: 200 },
  };

  const CLIENT_CAPTIONS = {
    antigravity: "~/.gemini/config/plugins/zotweave/mcp_config.json",
    dsh: "~/.dsh/profiles/<headless|desktop|web>/cordis.patch.yml",
    codex: "~/.codex/config.toml",
    claude: "Claude Code CLI",
    remote: "Remote Streamable HTTP / SSH Bridge",
  };

  const I18N = {
    en: {
      mainHeading: "MCP Service & Settings",
      footerTagline: "ZotWeave · Unified Zotero MCP for Antigravity, DeepSeek Harness, Codex & Claude",
      tabServer: "Server & Remote",
      tabContent: "Content Presets",
      tabSemantic: "Semantic & API",
      tabIndex: "Index & Stats",
      tabClients: "Client Config",
      infoServerTitle: "Streamable HTTP MCP Service",
      infoServerDesc: "Exposes 23 native Zotero tools for metadata, FTS5 full-text, paged PDF reading, semantic retrieval, citations, and safe writes.",
      stepServer1: "Enable server",
      stepServer2: "Configure access & token",
      stepServer3: "Connect AI clients",
      infoContentTitle: "Content & Token Budget Presets",
      infoContentDesc: "Control default PDF slice lengths, item counts, and whitespace compression so AI agents stay fast and within context limits.",
      stepContent1: "Pick a preset",
      stepContent2: "Fine-tune in Custom",
      stepContent3: "Enable compression",
      infoSemanticTitle: "Universal Embedding & Hybrid Search",
      infoSemanticDesc: "Point to any localhost Ollama, LAN vLLM/Xinference, or cloud OpenAI-compatible embedding URL. Supports cross-lingual retrieval and FTS5 RRF fusion.",
      stepSem1: "Configure Base URL",
      stepSem2: "Test connection",
      stepSem3: "Build index",
      infoIndexTitle: "Local Int8 Vector Index Engine",
      infoIndexDesc: "Stores 4x smaller Int8-quantized embeddings in your local Zotero Profile directory, safe from OneDrive/iCloud database locks.",
      stepIdx1: "Build incremental",
      stepIdx2: "Monitor progress",
      stepIdx3: "Enable auto-sync",
      infoClientsTitle: "Multi-Client Ready Configurations",
      infoClientsDesc: "Snippets automatically reflect your live port, remote host setting, access mode, and Bearer token across all four supported AI clients.",
      stepCli1: "Select client",
      stepCli2: "Copy live config",
      stepCli3: "Start querying",
      lblEnabled: "Enable Streamable HTTP MCP server",
      subEnabled: "Expose 23 search, FTS5, paged PDF, semantic, citation, and write tools",
      lblPort: "Port",
      subPort: "Range 1024–65535 (default 23121)",
      btnRestart: "Apply & Restart",
      lblAllowRemote: "Allow remote access (0.0.0.0)",
      subAllowRemote: "Connect from LAN machines, SSH devboxes, or Docker containers",
      warnRemote: "Warning: Remote access binds 0.0.0.0. Set a Bearer token below before exposing ZotWeave on a network.",
      lblRequireRemoteAuth: "Require Bearer token for remote requests",
      subRequireRemoteAuth: "Recommended: rejects unauthenticated non-localhost traffic with HTTP 401",
      secSecurity: "Permissions & Authentication",
      lblMode: "Access Mode",
      subMode: "Read-only mode blocks all create/update/note/tag/collection mutations",
      optReadWrite: "Read & Write",
      optReadOnly: "Read-Only",
      lblAllowTrash: "Allow moving items to Trash",
      subAllowTrash: "Disabled by default; permanent hard deletion is never supported",
      lblToken: "Bearer Token",
      subToken: "Optional on localhost; strongly recommended for remote access",
      btnGenToken: "Generate",
      btnClear: "Clear",
      presetMinName: "Minimal",
      presetPreName: "Preview",
      presetStdName: "Standard",
      presetComName: "Complete",
      presetCusName: "Custom",
      presetCusMeta: "Manual",
      lblMaxChars: "Max content characters per read",
      lblSearchLimit: "Default search result limit",
      lblMaxAtts: "Max attachments returned per item",
      lblMaxNotes: "Max child notes returned per item",
      lblMaxAnns: "Max annotations returned per query",
      secFormatting: "Formatting & Compression",
      lblIncMeta: "Include detailed bibliographic metadata",
      subIncMeta: "Return abstract, DOI, venue, volume, pages, and extra fields",
      lblIncSnap: "Allow HTML webpage snapshot fallback",
      subIncSnap: "When no PDF exists, read saved HTML snapshots",
      lblCompress: "Compress whitespace to save tokens",
      subCompress: "Collapse extra spaces and blank lines in extracted PDF text",
      lblSemEnabled: "Enable semantic search",
      subSemEnabled: "Works with any local Ollama, LAN vLLM/Xinference, or cloud OpenAI-compatible URL",
      lblSemHybrid: "Default Hybrid RRF (Semantic + FTS5)",
      subSemHybrid: "Combines concept similarity with exact keyword/term hits",
      lblEmbUrl: "API Base URL",
      lblEmbKey: "API Key (optional for local/LAN)",
      btnShow: "Show",
      btnHide: "Hide",
      lblEmbModel: "Embedding Model",
      lblEmbDims: "Dimensions",
      subEmbDims: "Set 0 to auto-detect from API response",
      btnTestEmb: "Test Connection",
      secRateChunk: "Rate Limit, Cost & Local Storage",
      lblEmbTimeout: "API Timeout (5–600 sec)",
      lblRpmTpm: "Rate Limits: RPM / TPM (0 = unlimited)",
      lblCost: "Estimated Cost ($ / 1M tokens)",
      lblChunk: "Chunk chars / Max chunks per paper",
      lblDbPath: "Index SQLite Path",
      subDbPath: "Blank = local non-cloud Zotero Profile dir (prevents OneDrive lockups)",
      statItems: "Indexed Items",
      statVectors: "Int8 Vectors",
      statDbSize: "Local DB Size",
      statState: "Task Status",
      warnMismatch: "Configured model or dimensions differ from stored index. Rebuild to apply the new model.",
      lblAutoIndex: "Auto-update index on item changes",
      subAutoIndex: "Incrementally embeds added or modified items in background (3s debounce)",
      btnBuild: "Build Incremental",
      btnRebuild: "Rebuild All",
      btnRetry: "Retry Failed",
      btnPause: "Pause",
      btnResume: "Resume",
      btnAbort: "Abort",
      btnClearIdx: "Clear",
      btnRefresh: "Refresh",
      secUsage: "Embedding API Usage",
      btnResetUsage: "Reset",
      tabRemoteHttp: "Remote HTTP",
      btnCopy: "Copy",
      copied: "Copied!",
    },
    zh: {
      mainHeading: "MCP 服务与设置",
      footerTagline: "ZotWeave · 统一 Zotero MCP 服务（Antigravity / DeepSeek Harness / Codex / Claude）",
      tabServer: "服务器与远程",
      tabContent: "内容预设",
      tabSemantic: "语义与 API",
      tabIndex: "索引与统计",
      tabClients: "四端配置",
      infoServerTitle: "Streamable HTTP MCP 服务",
      infoServerDesc: "在 Zotero 内置标准 MCP 服务，直接提供 23 个检索、FTS5 全文、分页读 PDF、语义检索、引文导出与安全写入工具。",
      stepServer1: "启用服务",
      stepServer2: "配置权限与令牌",
      stepServer3: "接入 AI 客户端",
      infoContentTitle: "内容与 Token 预算控制",
      infoContentDesc: "按场景选择正文切片长度、条目上限与空白压缩策略，兼顾检索速度与上下文窗口开销。",
      stepContent1: "选择预设档位",
      stepContent2: "自定义微调参数",
      stepContent3: "启用空白压缩",
      infoSemanticTitle: "通用 Embedding 与混合检索",
      infoSemanticDesc: "支持本机 Ollama、内网 vLLM/Xinference 及任意 OpenAI 兼容 URL，结合 FTS5 实现跨语言语义与关键词混合召回。",
      stepSem1: "填写接口地址",
      stepSem2: "测试连通性",
      stepSem3: "构建本地索引",
      infoIndexTitle: "本地 Int8 向量索引引擎",
      infoIndexDesc: "采用 4 倍压缩的 Int8 量化向量，默认存放于本机 Zotero Profile 目录，彻底避免 OneDrive / iCloud 同步锁库。",
      stepIdx1: "构建增量索引",
      stepIdx2: "查看进度与耗时",
      stepIdx3: "开启自动同步",
      infoClientsTitle: "四端客户端一键配置",
      infoClientsDesc: "以下配置会随当前端口、远程监听、访问模式与 Bearer Token 实时更新，复制即用。",
      stepCli1: "选择客户端",
      stepCli2: "复制实时配置",
      stepCli3: "开始文献检索",
      lblEnabled: "启用 Streamable HTTP MCP 服务",
      subEnabled: "向 AI 客户端提供 23 个检索、FTS5、分页读 PDF、语义搜索与安全写入工具",
      lblPort: "监听端口",
      subPort: "范围 1024–65535（默认 23121）",
      btnRestart: "应用并重启",
      lblAllowRemote: "允许远程访问（监听 0.0.0.0）",
      subAllowRemote: "供局域网设备、远程 SSH 开发机或容器内 Agent 连接",
      warnRemote: "安全提示：远程访问会监听 0.0.0.0，请务必先在下方配置 Bearer Token。",
      lblRequireRemoteAuth: "远程非本机请求必须携带 Bearer Token",
      subRequireRemoteAuth: "强烈推荐：未鉴权的非本机流量将返回 HTTP 401",
      secSecurity: "权限与安全鉴权",
      lblMode: "访问权限模式",
      subMode: "只读模式将拦截全部新建、修改、笔记、标签与合集写操作",
      optReadWrite: "读写模式",
      optReadOnly: "只读模式",
      lblAllowTrash: "允许将条目移入回收站",
      subAllowTrash: "默认关闭；任何情况下均不支持永久硬删除",
      lblToken: "Bearer Token 密钥",
      subToken: "本机可选；开启远程访问后强烈建议配置",
      btnGenToken: "随机生成",
      btnClear: "清空",
      presetMinName: "极简",
      presetPreName: "预览",
      presetStdName: "标准",
      presetComName: "完整",
      presetCusName: "自定义",
      presetCusMeta: "手动调节",
      lblMaxChars: "单次正文读取上限（字符）",
      lblSearchLimit: "默认检索返回条数",
      lblMaxAtts: "单条目最大返回附件数",
      lblMaxNotes: "单条目最大返回子笔记数",
      lblMaxAnns: "单次最大返回批注数",
      secFormatting: "格式化与压缩",
      lblIncMeta: "详情中包含完整书目元数据",
      subIncMeta: "返回摘要、DOI、期刊、卷期页码与 Extra 字段",
      lblIncSnap: "无 PDF 时允许回退读取 HTML 网页快照",
      subIncSnap: "条目不含 PDF 附件时自动读取网页快照正文",
      lblCompress: "压缩冗余空白字符以节省 Token",
      subCompress: "自动折叠 PDF 提取文本中的多余空格与连续空行",
      lblSemEnabled: "启用语义搜索",
      subSemEnabled: "通用 URL 配置：兼容本机 Ollama、内网服务与 OpenAI/SiliconFlow 等任意接口",
      lblSemHybrid: "默认开启混合检索（语义 + FTS5 RRF）",
      subSemHybrid: "融合跨语言语义召回与专有名词精准命中",
      lblEmbUrl: "API Base URL",
      lblEmbKey: "API 密钥（本机/内网无鉴权可留空）",
      btnShow: "显示",
      btnHide: "隐藏",
      lblEmbModel: "Embedding 模型",
      lblEmbDims: "向量维度",
      subEmbDims: "填 0 自动从 API 响应检测维度",
      btnTestEmb: "测试连接",
      secRateChunk: "限速、费率与本地存储",
      lblEmbTimeout: "API 超时（5–600 秒）",
      lblRpmTpm: "速率限制：RPM / TPM（0 = 不限）",
      lblCost: "估算费率（美元 / 1M 令牌）",
      lblChunk: "分块长度（字符）/ 单篇最大块数",
      lblDbPath: "索引库路径",
      subDbPath: "留空 = 本机非云盘 Zotero Profile 目录（彻底避免 OneDrive 锁库）",
      statItems: "已索引文献",
      statVectors: "Int8 向量数",
      statDbSize: "本地库体积",
      statState: "任务状态",
      warnMismatch: "当前模型或维度与已有索引不一致，请点击「重建全部」应用新配置。",
      lblAutoIndex: "文献变更时后台自动增量更新",
      subAutoIndex: "新增或修改条目后 3 秒防抖自动更新向量",
      btnBuild: "构建增量索引",
      btnRebuild: "重建全部",
      btnRetry: "重试失败",
      btnPause: "暂停",
      btnResume: "继续",
      btnAbort: "中止",
      btnClearIdx: "清空",
      btnRefresh: "刷新",
      secUsage: "Embedding API 用量统计",
      btnResetUsage: "重置",
      tabRemoteHttp: "远程 HTTP",
      btnCopy: "复制",
      copied: "已复制！",
    },
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function bindClickable(el, handler) {
    el.addEventListener("click", handler);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handler(e);
      }
    });
  }

  function updateTabIndicator() {
    const nav = byId("zw-tabs-nav");
    const ind = byId("zw-tab-indicator");
    if (!nav || !ind) return;
    const activeBtn = nav.querySelector('.zw-tab-btn[data-active="true"]');
    if (!activeBtn) return;
    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    if (width > 0) {
      ind.style.left = `${left}px`;
      ind.style.width = `${width}px`;
      nav.setAttribute("data-indicator-ready", "true");
    }
  }

  function applyI18n() {
    const dict = I18N[lang] || I18N.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (k && dict[k]) el.textContent = dict[k];
    });
    const langBtn = byId("zw-lang-toggle");
    if (langBtn) langBtn.textContent = lang === "zh" ? "EN" : "中文";
    window.requestAnimationFrame(updateTabIndicator);
  }

  function setActiveTab(tab) {
    activeTab = tab;
    document.querySelectorAll(".zw-tab-btn").forEach((btn) => {
      const isAct = btn.getAttribute("data-tab") === tab;
      btn.setAttribute("data-active", isAct ? "true" : "false");
      btn.setAttribute("aria-selected", isAct ? "true" : "false");
    });
    document.querySelectorAll(".zw-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `zw-panel-${tab}`);
    });
    window.requestAnimationFrame(updateTabIndicator);
    if (tab === "index") {
      refreshSemanticStats();
    }
  }

  function buildSnippet(client, cfg) {
    const host = client === "remote" || cfg.allowRemote ? "<YOUR-ZOTERO-HOST-IP>" : "127.0.0.1";
    const localUrl = `http://127.0.0.1:${cfg.port}/mcp`;
    const token = (cfg.authToken || "").trim();

    if (client === "antigravity") {
      const base = JSON.stringify({ mcpServers: { zotweave: { url: localUrl } } }, null, 2);
      return token
        ? `${base}\n\n# With Bearer token enabled, prefer the ZotWeave Stdio bridge:\n# ZOTWEAVE_URL=${localUrl}  ZOTWEAVE_TOKEN=${token}`
        : base;
    }
    if (client === "dsh") {
      const endpoint = cfg.allowRemote ? `http://${host}:${cfg.port}/mcp` : localUrl;
      const lines = [
        "# 1. Install official DSH plugin (desktop / web / headless):",
        "dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz",
        "# Or from local repo: node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless",
        "",
        "# 2. Optional cordis.patch.yml override (or configure live in DSH Plugins -> ZotWeave):",
        "- id: zotweave",
        '  name: "dsh-zotweave"',
        "  config:",
        `    endpoint: ${JSON.stringify(endpoint)}`,
        `    mode: ${JSON.stringify(cfg.mode)}`,
      ];
      if (token) lines.push(`    token: ${JSON.stringify(token)}`);
      return lines.join("\n");
    }
    if (client === "claude") {
      const headerFlag = token ? ` --header "Authorization: Bearer ${token}"` : "";
      return `claude mcp add --transport http zotweave ${localUrl}${headerFlag}`;
    }
    if (client === "codex") {
      const lines = [
        "[mcp_servers.zotweave]",
        `url = "${localUrl}"`,
      ];
      if (token) lines.push(`http_headers = { Authorization = "Bearer ${token}" }`);
      return lines.join("\n");
    }
    if (client === "remote") {
      return [
        `# 1. Enable "Allow remote access" + Bearer Token on Server tab`,
        `Endpoint: http://<YOUR-LAN-IP>:${cfg.port}/mcp`,
        `Header:   Authorization: Bearer ${token || "<GENERATE-A-TOKEN>"}`,
        "",
        `# 2. Health check from remote machine:`,
        `curl -s http://<YOUR-LAN-IP>:${cfg.port}/health`,
        "",
        `# 3. Remote Stdio bridge (SSH devbox / Docker container):`,
        `ZOTWEAVE_URL="http://<YOUR-LAN-IP>:${cfg.port}/mcp" \\`,
        `ZOTWEAVE_TOKEN="${token || "<GENERATE-A-TOKEN>"}" \\`,
        `node zotweave-mcp-bridge.mjs`,
      ].join("\n");
    }
    return localUrl;
  }

  function syncPresetUI(preset) {
    document.querySelectorAll(".zw-preset-card").forEach((card) => {
      const isAct = card.getAttribute("data-preset") === preset;
      card.classList.toggle("active", isAct);
      card.setAttribute("aria-pressed", isAct ? "true" : "false");
    });
    const isCustom = preset === "custom";
    const presetVals = PRESETS[preset];
    for (const [id, key] of [
      ["zw-max-chars", "maxContentChars"],
      ["zw-search-limit", "defaultSearchLimit"],
      ["zw-max-attachments", "maxAttachments"],
      ["zw-max-notes", "maxNotes"],
      ["zw-max-annotations", "maxAnnotations"],
    ]) {
      const el = byId(id);
      if (!el) continue;
      el.disabled = !isCustom;
      if (presetVals && document.activeElement !== el) {
        el.value = String(presetVals[key]);
      }
    }
  }

  function refreshUI() {
    const addon = Zotero.ZotWeave;
    if (!addon) return;
    const cfg = addon.getConfig();
    const status = addon.getStatus();

    const setVal = (id, v) => {
      const el = byId(id);
      if (el && document.activeElement !== el) el.value = String(v);
    };
    const setChk = (id, v) => {
      const el = byId(id);
      if (el) el.checked = Boolean(v);
    };

    setChk("zw-enabled", cfg.enabled);
    setVal("zw-port", cfg.port);
    setChk("zw-allow-remote", cfg.allowRemote);
    setChk("zw-require-remote-auth", cfg.requireAuthForRemote);
    setVal("zw-mode", cfg.mode);
    setChk("zw-allow-trash", cfg.allowTrash);
    setVal("zw-token", cfg.authToken || "");

    const warnRemote = byId("zw-remote-warn");
    if (warnRemote) warnRemote.classList.toggle("show", Boolean(cfg.allowRemote));

    setVal("zw-max-chars", cfg.maxContentChars);
    setVal("zw-search-limit", cfg.defaultSearchLimit);
    setVal("zw-max-attachments", cfg.maxAttachments);
    setVal("zw-max-notes", cfg.maxNotes);
    setVal("zw-max-annotations", cfg.maxAnnotations);
    syncPresetUI(cfg.contentPreset);
    setChk("zw-include-metadata", cfg.includeMetadata);
    setChk("zw-include-snapshots", cfg.includeWebpageSnapshots);
    setChk("zw-compress-ws", cfg.compressWhitespace);

    setChk("zw-sem-enabled", cfg.semantic.enabled);
    setChk("zw-sem-hybrid", cfg.semantic.hybridSearchDefault);
    setVal("zw-emb-url", cfg.semantic.baseUrl);
    setVal("zw-emb-key", cfg.semantic.apiKey);
    setVal("zw-emb-model", cfg.semantic.model);
    setVal("zw-emb-dims", cfg.semantic.dimensions);
    setVal("zw-emb-timeout", cfg.semantic.timeoutSec);
    setVal("zw-rate-rpm", cfg.semantic.rateLimitRpm);
    setVal("zw-rate-tpm", cfg.semantic.rateLimitTpm);
    setVal("zw-cost-per-m", cfg.semantic.costPerMillionTokens);
    setVal("zw-chunk-chars", cfg.semantic.chunkChars);
    setVal("zw-max-chunks", cfg.semantic.maxChunksPerItem);
    setVal("zw-db-path", cfg.semantic.indexDbPath);
    setChk("zw-auto-index", cfg.semantic.autoUpdateIndex);

    const pillEl = byId("zw-status-pill");
    const pillTxt = byId("zw-status-text");
    if (pillEl && pillTxt) {
      if (status.running) {
        const hostTag = status.allowRemote ? "0.0.0.0" : "127.0.0.1";
        pillTxt.textContent = `${hostTag}:${status.port}`;
        pillEl.className = status.allowRemote ? "zw-status-pill zw-pill-warn" : "zw-status-pill zw-pill-ok";
      } else {
        pillTxt.textContent = status.lastError ? (lang === "zh" ? "异常" : "Error") : (lang === "zh" ? "已停止" : "Stopped");
        pillEl.className = "zw-status-pill zw-pill-err";
      }
    }

    const detailEl = byId("zw-status-detail");
    if (detailEl) {
      if (status.running) {
        detailEl.textContent =
          `Endpoint: http://${status.bindHost}:${status.port}/mcp  ·  Tools: ${status.toolCount}  ·  ` +
          `Sessions: ${status.activeSessions}  ·  Better BibTeX: ${status.betterBibTeX ? "Active" : "Optional (Native OK)"}`;
      } else if (status.lastError) {
        detailEl.textContent = `Server error: ${status.lastError}`;
      } else {
        detailEl.textContent = lang === "zh" ? "服务器已停止。" : "Server is stopped.";
      }
    }

    const snippetEl = byId("zw-snippet");
    if (snippetEl) snippetEl.textContent = buildSnippet(activeClient, cfg);
    const captionEl = byId("zw-code-caption");
    if (captionEl) captionEl.textContent = CLIENT_CAPTIONS[activeClient] || "";
  }

  async function refreshSemanticStats() {
    const addon = Zotero.ZotWeave;
    if (!addon || !addon.getSemanticStatus) return;
    try {
      const s = await addon.getSemanticStatus();
      const idx = s.index || {};
      const prog = s.progress || {};
      const usage = s.apiUsage || {};

      if (byId("zw-stat-items")) {
        byId("zw-stat-items").textContent = `${idx.indexedItems || 0}` + (idx.failedItems ? ` (${idx.failedItems}!)` : "");
      }
      if (byId("zw-stat-vectors")) byId("zw-stat-vectors").textContent = `${idx.totalVectors || 0}`;
      if (byId("zw-stat-dbsize")) byId("zw-stat-dbsize").textContent = `${idx.dbSizeMB ?? 0} MB`;
      if (byId("zw-stat-state")) byId("zw-stat-state").textContent = String(prog.state || "idle");

      const mismatchEl = byId("zw-mismatch-warn");
      if (mismatchEl) mismatchEl.classList.toggle("show", Boolean(s.dimensionMismatch || s.modelMismatch));

      const pct = prog.total > 0 ? Math.min(100, Math.round((prog.processed / prog.total) * 100)) : 0;
      if (byId("zw-progress-fill")) byId("zw-progress-fill").style.width = `${pct}%`;

      if (byId("zw-progress-text")) {
        const parts = [];
        if (prog.total > 0) {
          parts.push(`${prog.processed}/${prog.total} (${pct}%)`);
          parts.push(`ok=${prog.succeeded} skip=${prog.skipped} fail=${prog.failed}`);
        } else {
          parts.push(lang === "zh" ? "空闲：点击下方按钮开始构建本地 Int8 向量索引" : "Idle: click Build Incremental below to index your library");
        }
        if (prog.etaSeconds !== null && prog.etaSeconds !== undefined && prog.state === "indexing") {
          parts.push(`ETA ~${prog.etaSeconds}s`);
        }
        if (prog.currentItemTitle) parts.push(prog.currentItemTitle.slice(0, 56));
        if (prog.lastError) parts.push(`Error: ${prog.lastError.slice(0, 120)}`);
        byId("zw-progress-text").textContent = parts.join("  ·  ");
      }

      if (byId("zw-db-path-info")) {
        byId("zw-db-path-info").textContent =
          `DB: ${idx.dbPath || "(not opened)"}  ·  Dims: ${idx.storedDimensions || "—"}  ·  ` +
          `Model: ${idx.storedModel || "—"}  ·  ZH/EN: ${idx.zhVectors || 0}/${idx.enVectors || 0}`;
      }

      if (byId("zw-usage-detail")) {
        byId("zw-usage-detail").textContent =
          `Tokens: ${usage.totalTokens || 0} (session ${usage.sessionTokens || 0})  ·  ` +
          `Requests: ${usage.totalRequests || 0}  ·  Est. Cost: $${Number(usage.estimatedCostUsd || 0).toFixed(4)}  ·  ` +
          `RPM/TPM: ${usage.currentRpm || 0}/${usage.currentTpm || 0}  ·  429/Limits: ${usage.rateLimitHits || 0}`;
      }

      if (prog.state === "indexing" || prog.state === "paused") {
        if (!pollTimer) pollTimer = setInterval(refreshSemanticStats, 1200);
      } else if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    } catch {
      // Ignore refresh race errors
    }
  }

  function copyToClipboard(text) {
    try {
      const helper = Components.classes["@mozilla.org/widget/clipboardhelper;1"].getService(
        Components.interfaces.nsIClipboardHelper
      );
      helper.copyString(text);
    } catch {
      // Ignore
    }
  }

  window.ZotWeavePrefs = {
    init() {
      const addon = Zotero.ZotWeave;
      if (!addon) return;

      applyI18n();

      byId("zw-lang-toggle")?.addEventListener("click", () => {
        lang = lang === "zh" ? "en" : "zh";
        applyI18n();
        refreshUI();
        refreshSemanticStats();
      });

      document.querySelectorAll(".zw-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => setActiveTab(btn.getAttribute("data-tab") || "server"));
      });
      window.addEventListener("resize", updateTabIndicator);

      // Server & Remote
      byId("zw-enabled")?.addEventListener("change", (e) => {
        addon.updateConfig({ enabled: Boolean(e.target.checked) });
        setTimeout(refreshUI, 240);
      });
      byId("zw-allow-remote")?.addEventListener("change", (e) => {
        addon.updateConfig({ allowRemote: Boolean(e.target.checked) });
        setTimeout(refreshUI, 240);
      });
      byId("zw-require-remote-auth")?.addEventListener("change", (e) => {
        addon.updateConfig({ requireAuthForRemote: Boolean(e.target.checked) });
        refreshUI();
      });
      byId("zw-restart")?.addEventListener("click", () => {
        const portVal = parseInt(byId("zw-port")?.value || "23121", 10);
        if (Number.isInteger(portVal) && portVal >= 1024 && portVal <= 65535) {
          addon.updateConfig({ port: portVal });
        }
        addon.restartServer();
        setTimeout(refreshUI, 220);
      });
      byId("zw-mode")?.addEventListener("change", (e) => {
        addon.updateConfig({ mode: e.target.value });
        refreshUI();
      });
      byId("zw-allow-trash")?.addEventListener("change", (e) => {
        addon.updateConfig({ allowTrash: Boolean(e.target.checked) });
        refreshUI();
      });
      byId("zw-token")?.addEventListener("change", (e) => {
        addon.updateConfig({ authToken: String(e.target.value || "").trim() });
        refreshUI();
      });
      byId("zw-gen-token")?.addEventListener("click", () => {
        const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let tok = "zw_";
        for (let i = 0; i < 32; i += 1) tok += chars[Math.floor(Math.random() * chars.length)];
        addon.updateConfig({ authToken: tok });
        if (byId("zw-token")) byId("zw-token").value = tok;
        refreshUI();
      });
      byId("zw-clear-token")?.addEventListener("click", () => {
        addon.updateConfig({ authToken: "" });
        if (byId("zw-token")) byId("zw-token").value = "";
        refreshUI();
      });

      // Content Preset Cards
      document.querySelectorAll(".zw-preset-card").forEach((card) => {
        bindClickable(card, () => {
          const preset = card.getAttribute("data-preset") || "standard";
          addon.updateConfig({ contentPreset: preset });
          syncPresetUI(preset);
          refreshUI();
        });
      });
      for (const [id, key] of [
        ["zw-max-chars", "maxContentChars"],
        ["zw-search-limit", "defaultSearchLimit"],
        ["zw-max-attachments", "maxAttachments"],
        ["zw-max-notes", "maxNotes"],
        ["zw-max-annotations", "maxAnnotations"],
      ]) {
        byId(id)?.addEventListener("change", (e) => {
          const n = parseInt(e.target.value || "0", 10);
          if (Number.isFinite(n) && n > 0) addon.updateConfig({ [key]: n });
        });
      }
      byId("zw-include-metadata")?.addEventListener("change", (e) => addon.updateConfig({ includeMetadata: Boolean(e.target.checked) }));
      byId("zw-include-snapshots")?.addEventListener("change", (e) => addon.updateConfig({ includeWebpageSnapshots: Boolean(e.target.checked) }));
      byId("zw-compress-ws")?.addEventListener("change", (e) => addon.updateConfig({ compressWhitespace: Boolean(e.target.checked) }));

      // Quick Endpoint Chips & API Key Show/Hide
      document.querySelectorAll(".zw-chip").forEach((chip) => {
        bindClickable(chip, () => {
          const url = chip.getAttribute("data-ep-url") || "";
          const model = chip.getAttribute("data-ep-model") || "";
          addon.updateConfig({ semantic: { baseUrl: url, model } });
          if (byId("zw-emb-url")) byId("zw-emb-url").value = url;
          if (byId("zw-emb-model")) byId("zw-emb-model").value = model;
        });
      });
      byId("zw-toggle-key")?.addEventListener("click", () => {
        const keyEl = byId("zw-emb-key");
        const btn = byId("zw-toggle-key");
        if (!keyEl || !btn) return;
        const showing = keyEl.type === "text";
        keyEl.type = showing ? "password" : "text";
        const dict = I18N[lang] || I18N.en;
        btn.textContent = showing ? dict.btnShow : dict.btnHide;
      });

      const bindSem = (id, key, transform) => {
        byId(id)?.addEventListener("change", (e) => {
          const raw = e.target.type === "checkbox" ? e.target.checked : e.target.value;
          addon.updateConfig({ semantic: { [key]: transform ? transform(raw) : raw } });
          refreshUI();
        });
      };
      bindSem("zw-sem-enabled", "enabled", Boolean);
      bindSem("zw-sem-hybrid", "hybridSearchDefault", Boolean);
      bindSem("zw-emb-url", "baseUrl", (v) => String(v || "").trim());
      bindSem("zw-emb-key", "apiKey", (v) => String(v || "").trim());
      bindSem("zw-emb-model", "model", (v) => String(v || "").trim());
      bindSem("zw-emb-dims", "dimensions", (v) => Math.max(0, parseInt(v || "0", 10) || 0));
      bindSem("zw-emb-timeout", "timeoutSec", (v) => Math.max(5, Math.min(600, parseInt(v || "30", 10) || 30)));
      bindSem("zw-rate-rpm", "rateLimitRpm", (v) => Math.max(0, parseInt(v || "0", 10) || 0));
      bindSem("zw-rate-tpm", "rateLimitTpm", (v) => Math.max(0, parseInt(v || "0", 10) || 0));
      bindSem("zw-cost-per-m", "costPerMillionTokens", (v) => Math.max(0, parseFloat(v || "0") || 0));
      bindSem("zw-chunk-chars", "chunkChars", (v) => Math.max(200, Math.min(3000, parseInt(v || "1200", 10) || 1200)));
      bindSem("zw-max-chunks", "maxChunksPerItem", (v) => Math.max(1, Math.min(200, parseInt(v || "50", 10) || 50)));
      bindSem("zw-db-path", "indexDbPath", (v) => String(v || "").trim());
      bindSem("zw-auto-index", "autoUpdateIndex", Boolean);

      byId("zw-test-emb")?.addEventListener("click", async () => {
        const resEl = byId("zw-emb-test-result");
        if (resEl) {
          resEl.className = "zw-alert show zw-alert-warn";
          resEl.textContent = lang === "zh" ? "正在测试连接..." : "Testing connection...";
        }
        const override = {
          baseUrl: String(byId("zw-emb-url")?.value || "").trim(),
          apiKey: String(byId("zw-emb-key")?.value || "").trim(),
          model: String(byId("zw-emb-model")?.value || "").trim(),
          dimensions: Math.max(0, parseInt(byId("zw-emb-dims")?.value || "0", 10) || 0),
          timeoutSec: Math.max(5, Math.min(600, parseInt(byId("zw-emb-timeout")?.value || "30", 10) || 30)),
        };
        addon.updateConfig({ semantic: override });
        try {
          const r = await addon.testEmbeddingConnection(override);
          if (resEl) {
            if (r.ok) {
              resEl.className = "zw-alert show zw-alert-ok";
              resEl.textContent =
                lang === "zh"
                  ? `✓ 连接成功！端点：${r.endpointUsed} · 模型：${r.model} · 检测维度：${r.dimensions} · 延迟：${r.latencyMs}ms`
                  : `✓ Connected! Endpoint: ${r.endpointUsed} · Model: ${r.model} · Dimensions: ${r.dimensions} · Latency: ${r.latencyMs}ms`;
            } else {
              resEl.className = "zw-alert show zw-alert-err";
              resEl.textContent = `✗ ${r.error || "Connection failed"} (${r.latencyMs}ms)`;
            }
          }
        } catch (err) {
          if (resEl) {
            resEl.className = "zw-alert show zw-alert-err";
            resEl.textContent = `✗ ${err?.message || String(err)}`;
          }
        }
      });

      // Index Controls
      byId("zw-idx-build")?.addEventListener("click", () => {
        try { addon.startIndexJob("build"); } catch (err) { if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err); }
        refreshSemanticStats();
      });
      byId("zw-idx-rebuild")?.addEventListener("click", () => {
        const msg = lang === "zh" ? "确定要清空并重建全部向量索引吗？" : "Clear and rebuild the entire semantic vector index?";
        if (!window.confirm(msg)) return;
        try { addon.startIndexJob("rebuild"); } catch (err) { if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err); }
        refreshSemanticStats();
      });
      byId("zw-idx-retry")?.addEventListener("click", () => {
        try { addon.startIndexJob("retry_failed"); } catch (err) { if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err); }
        refreshSemanticStats();
      });
      byId("zw-idx-pause")?.addEventListener("click", () => { addon.pauseIndex(); refreshSemanticStats(); });
      byId("zw-idx-resume")?.addEventListener("click", () => { addon.resumeIndex(); refreshSemanticStats(); });
      byId("zw-idx-abort")?.addEventListener("click", () => { addon.abortIndex(); refreshSemanticStats(); });
      byId("zw-idx-clear")?.addEventListener("click", async () => {
        const msg = lang === "zh" ? "确定要清空所有向量索引数据吗？" : "Clear all stored semantic vectors?";
        if (!window.confirm(msg)) return;
        try { await addon.clearIndex(); } catch (err) { if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err); }
        refreshSemanticStats();
      });
      byId("zw-idx-refresh")?.addEventListener("click", () => refreshSemanticStats());
      byId("zw-usage-reset")?.addEventListener("click", () => {
        const msg = lang === "zh" ? "确定要重置所有 API 用量统计吗？" : "Reset all cumulative API usage statistics?";
        if (!window.confirm(msg)) return;
        addon.resetApiUsage();
        refreshSemanticStats();
      });

      // Client Snippets
      document.querySelectorAll(".zw-client-tab").forEach((btn) => {
        bindClickable(btn, () => {
          activeClient = btn.getAttribute("data-client") || "antigravity";
          document.querySelectorAll(".zw-client-tab").forEach((b) => b.classList.toggle("active", b === btn));
          refreshUI();
        });
      });
      byId("zw-copy-snippet")?.addEventListener("click", () => {
        const text = byId("zw-snippet")?.textContent || "";
        if (!text) return;
        copyToClipboard(text);
        const btn = byId("zw-copy-snippet");
        if (btn) {
          const dict = I18N[lang] || I18N.en;
          btn.textContent = dict.copied;
          setTimeout(() => { btn.textContent = dict.btnCopy; }, 1200);
        }
      });

      window.addEventListener("unload", () => {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        window.removeEventListener("resize", updateTabIndicator);
      });

      setActiveTab(activeTab);
      refreshUI();
      refreshSemanticStats();
      setTimeout(updateTabIndicator, 60);
    },
  };
})();
