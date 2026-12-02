/* global Zotero, document, window, Components */

(function () {
  let activeTab = "server";
  let activeClient = "antigravity";
  let lang = typeof Zotero !== "undefined" && String(Zotero.locale || "").toLowerCase().startsWith("zh") ? "zh" : "en";
  let pollTimer = null;

  const PRESETS = {
    minimal: { maxContentChars: 1500, defaultSearchLimit: 8, maxAttachments: 3, maxNotes: 3, maxAnnotations: 15 },
    preview: { maxContentChars: 4000, defaultSearchLimit: 12, maxAttachments: 5, maxNotes: 5, maxAnnotations: 25 },
    standard: { maxContentChars: 12000, defaultSearchLimit: 15, maxAttachments: 10, maxNotes: 10, maxAnnotations: 50 },
    complete: { maxContentChars: 60000, defaultSearchLimit: 30, maxAttachments: 50, maxNotes: 50, maxAnnotations: 200 },
  };

  const I18N = {
    en: {
      subtitle: "Unified Zotero MCP Server · Antigravity / DeepSeek Harness / Codex / Claude",
      tabServer: "Server & Remote",
      tabContent: "Content Presets",
      tabSemantic: "Semantic & API",
      tabIndex: "Index & Stats",
      tabClients: "Client Config",
      secServer: "MCP Server",
      lblEnabled: "Enable Streamable HTTP MCP server",
      subEnabled: "Expose local Zotero search, read, citation, semantic, and write tools",
      lblPort: "Port (1024–65535)",
      btnRestart: "Apply & Restart",
      lblAllowRemote: "Allow remote access (listen on 0.0.0.0)",
      subAllowRemote: "Enable when connecting from LAN, SSH devboxes, or containers",
      warnRemote: "Warning: Remote access binds 0.0.0.0. Configure a Bearer token below before exposing ZotWeave on a network.",
      lblRequireRemoteAuth: "Require Bearer token for non-localhost requests",
      secSecurity: "Permissions & Authentication",
      lblMode: "Access Mode",
      optReadWrite: "Read & Write (Full capabilities)",
      optReadOnly: "Read-Only (Block all writes)",
      lblAllowTrash: "Allow moving items to Zotero Trash",
      subAllowTrash: "Disabled by default; permanent deletion is never supported",
      lblToken: "Bearer Token",
      btnGenToken: "Generate",
      btnClear: "Clear",
      secContent: "Content & Token Budget",
      lblPreset: "Content Mode",
      subPreset: "Default budgets (explicit per-call tool arguments still override)",
      optMinimal: "Minimal (1.5K chars)",
      optPreview: "Preview (4K chars)",
      optStandard: "Standard (12K chars)",
      optComplete: "Complete (60K chars)",
      optCustom: "Custom",
      lblMaxChars: "Max content characters per read",
      lblSearchLimit: "Default search result limit",
      lblMaxAtts: "Max attachments returned per item",
      lblMaxNotes: "Max child notes returned per item",
      lblMaxAnns: "Max annotations returned per query",
      secFormatting: "Formatting Options",
      lblIncMeta: "Include detailed bibliographic metadata block",
      lblIncSnap: "Allow falling back to HTML webpage snapshots",
      lblCompress: "Compress redundant whitespace to save tokens",
      secSemantic: "Semantic Search & Universal Embedding Endpoint",
      lblSemEnabled: "Enable semantic search",
      subSemEnabled: "Works with any OpenAI-compatible (/v1) or Ollama (/api) local/LAN/cloud URL",
      lblSemHybrid: "Enable Hybrid RRF (fuse semantic + Zotero FTS5) by default",
      lblEmbUrl: "API Base URL",
      lblEmbKey: "API Key (blank for local/LAN)",
      lblEmbModel: "Embedding Model",
      lblEmbDims: "Dimensions (0 = Auto-detect)",
      btnTestEmb: "Test Connection",
      secRateChunk: "Rate Limit, Cost & Chunking",
      lblEmbTimeout: "API Timeout (5–600 sec)",
      lblRpm: "Max Requests/min (RPM, 0 = unlimited)",
      lblTpm: "Max Tokens/min (TPM, 0 = unlimited)",
      lblCost: "Estimated Cost ($ / 1M tokens)",
      lblChunk: "Chunk chars / Max chunks per paper",
      lblDbPath: "Index DB Path (blank = local Profile dir)",
      secIndexStats: "Vector Index Status (Int8 Quantized)",
      statItems: "Indexed Items",
      statVectors: "Int8 Vectors",
      statDbSize: "Local DB Size",
      statState: "Task Status",
      warnMismatch: "Configured model or dimensions differ from stored index. Rebuild to apply the new model.",
      secIndexCtrl: "Index Controls",
      lblAutoIndex: "Auto-update vectors when items are added or modified",
      btnBuild: "Build Incremental",
      btnRebuild: "Rebuild All",
      btnRetry: "Retry Failed",
      btnPause: "Pause",
      btnResume: "Resume",
      btnAbort: "Abort",
      btnClearIdx: "Clear Index",
      btnRefresh: "Refresh",
      secUsage: "Embedding API Usage",
      btnResetUsage: "Reset Usage Stats",
      secClients: "Client Snippets (Synced with Current Port / Remote / Token)",
      tabRemoteHttp: "Remote HTTP",
      btnCopy: "Copy",
      copied: "Copied!",
    },
    zh: {
      subtitle: "统一 Zotero MCP 服务 · 兼容 Antigravity / DeepSeek Harness / Codex / Claude",
      tabServer: "服务器与远程",
      tabContent: "内容与预设",
      tabSemantic: "语义与 API",
      tabIndex: "索引与统计",
      tabClients: "四端配置",
      secServer: "MCP 服务器",
      lblEnabled: "启用本地 Streamable HTTP MCP 服务",
      subEnabled: "向 AI 客户端开放文献检索、分页深读、引用、语义搜索与安全写入",
      lblPort: "监听端口（1024–65535）",
      btnRestart: "应用并重启",
      lblAllowRemote: "允许远程访问（监听 0.0.0.0）",
      subAllowRemote: "供局域网设备、远程 SSH 开发机或容器内 Agent 连接",
      warnRemote: "安全提示：已开启 0.0.0.0 远程监听，请务必在下方设置 Bearer Token 后再接入网络。",
      lblRequireRemoteAuth: "远程非本机请求必须携带 Bearer Token",
      secSecurity: "权限与安全鉴权",
      lblMode: "访问权限模式",
      optReadWrite: "读写模式（完整能力）",
      optReadOnly: "只读模式（拦截全部写操作）",
      lblAllowTrash: "允许将条目移入 Zotero 回收站",
      subAllowTrash: "默认关闭；任何情况下均不支持永久硬删除",
      lblToken: "Bearer Token 密钥",
      btnGenToken: "随机生成",
      btnClear: "清空",
      secContent: "内容与 Token 预算预设",
      lblPreset: "内容模式",
      subPreset: "作为全局默认上限（AI 单次调用显式传参时仍以当次参数为准）",
      optMinimal: "极简（1.5K 字符）",
      optPreview: "预览（4K 字符）",
      optStandard: "标准（12K 字符）",
      optComplete: "完整（60K 字符）",
      optCustom: "自定义",
      lblMaxChars: "单次正文读取上限（字符）",
      lblSearchLimit: "默认检索返回条数",
      lblMaxAtts: "单条目最大返回附件数",
      lblMaxNotes: "单条目最大返回子笔记数",
      lblMaxAnns: "单次最大返回高亮批注数",
      secFormatting: "格式化选项",
      lblIncMeta: "详情中返回完整书目元数据字段",
      lblIncSnap: "无 PDF 时允许回退读取 HTML 网页快照",
      lblCompress: "压缩冗余空白字符以节省上下文 Token",
      secSemantic: "语义搜索与通用 Embedding 接口",
      lblSemEnabled: "启用语义搜索",
      subSemEnabled: "通用 URL 配置：兼容本机 Ollama、内网服务与 OpenAI/SiliconFlow 等任意接口",
      lblSemHybrid: "默认开启混合检索（RRF 融合语义向量 + Zotero FTS5）",
      lblEmbUrl: "Embedding API Base URL",
      lblEmbKey: "API 密钥（本机/内网无鉴权可留空）",
      lblEmbModel: "Embedding 模型名称",
      lblEmbDims: "向量维度（0 = 自动检测）",
      btnTestEmb: "测试连接",
      secRateChunk: "速率限制、费用与切片存储",
      lblEmbTimeout: "API 请求超时（5–600 秒）",
      lblRpm: "每分钟最大请求数（RPM，0 = 不限）",
      lblTpm: "每分钟最大令牌数（TPM，0 = 不限）",
      lblCost: "估算费率（美元 / 1M 令牌）",
      lblChunk: "切片长度（字符）/ 单篇最大切片数",
      lblDbPath: "索引库路径（留空 = 本机 Profile 非云盘目录）",
      secIndexStats: "向量索引状态（Int8 标量量化）",
      statItems: "已索引文献",
      statVectors: "Int8 向量数",
      statDbSize: "本地库体积",
      statState: "任务状态",
      warnMismatch: "当前配置的模型或维度与已有索引不一致，请点击「重建全部」应用新配置。",
      secIndexCtrl: "索引任务控制",
      lblAutoIndex: "文献新增或修改时后台自动增量更新向量",
      btnBuild: "构建增量索引",
      btnRebuild: "重建全部",
      btnRetry: "重试失败条目",
      btnPause: "暂停",
      btnResume: "继续",
      btnAbort: "中止",
      btnClearIdx: "清空索引",
      btnRefresh: "刷新",
      secUsage: "Embedding API 用量统计",
      btnResetUsage: "重置统计",
      secClients: "客户端配置代码（自动同步当前端口 / 远程 / Token）",
      tabRemoteHttp: "远程 HTTP",
      btnCopy: "复制",
      copied: "已复制！",
    },
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function applyI18n() {
    const dict = I18N[lang] || I18N.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (k && dict[k]) el.textContent = dict[k];
    });
  }

  function setActiveTab(tab) {
    activeTab = tab;
    document.querySelectorAll(".zw-nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tab);
    });
    document.querySelectorAll(".zw-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `zw-panel-${tab}`);
    });
    if (tab === "index") {
      refreshSemanticStats();
    }
  }

  function buildSnippet(client, cfg) {
    const host = client === "remote" || cfg.allowRemote ? "<YOUR-ZOTERO-HOST-IP>" : "127.0.0.1";
    const localUrl = `http://127.0.0.1:${cfg.port}/mcp`;
    const url = client === "remote" ? `http://${host}:${cfg.port}/mcp` : localUrl;
    const token = (cfg.authToken || "").trim();

    if (client === "antigravity") {
      const server = { url };
      return JSON.stringify({ mcpServers: { zotweave: server } }, null, 2) +
        (token ? `\n\n// Note: With Bearer token enabled, use ZotWeave's Stdio bridge with ZOTWEAVE_TOKEN=${token}` : "");
    }
    if (client === "dsh") {
      const lines = [
        "# ~/.dsh/profiles/<headless|desktop|web>/cordis.patch.yml",
        "- insert:",
        "    - id: zotweave",
        '      name: "dsh-zotweave"',
        "      config:",
        `        endpoint: ${JSON.stringify(cfg.allowRemote ? `http://${host}:${cfg.port}/mcp` : localUrl)}`,
        `        mode: ${JSON.stringify(cfg.mode)}`,
      ];
      if (token) lines.push(`        token: ${JSON.stringify(token)}`);
      return lines.join("\n");
    }
    if (client === "claude") {
      const headerFlag = token ? ` --header "Authorization: Bearer ${token}"` : "";
      return `claude mcp add --transport http zotweave ${localUrl}${headerFlag}`;
    }
    if (client === "codex") {
      const lines = [
        "# ~/.codex/config.toml",
        "[mcp_servers.zotweave]",
        `url = "${localUrl}"`,
      ];
      if (token) {
        lines.push(`http_headers = { Authorization = "Bearer ${token}" }`);
      }
      return lines.join("\n");
    }
    if (client === "remote") {
      return [
        `# Remote Streamable HTTP (enable 'Allow remote access' + Bearer token first)`,
        `URL: http://<YOUR-LAN-IP>:${cfg.port}/mcp`,
        `Header: Authorization: Bearer ${token || "<SET-A-BEARER-TOKEN>"}`,
        "",
        "# Example curl health check:",
        `curl -s http://<YOUR-LAN-IP>:${cfg.port}/health`,
        "",
        "# Example bridge env on remote SSH / container machine:",
        `ZOTWEAVE_URL="http://<YOUR-LAN-IP>:${cfg.port}/mcp" \\`,
        `ZOTWEAVE_TOKEN="${token || "<SET-A-BEARER-TOKEN>"}" \\`,
        `node zotweave-mcp-bridge.mjs`,
      ].join("\n");
    }
    return url;
  }

  function syncPresetFieldLock(preset) {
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

    setVal("zw-content-preset", cfg.contentPreset);
    setVal("zw-max-chars", cfg.maxContentChars);
    setVal("zw-search-limit", cfg.defaultSearchLimit);
    setVal("zw-max-attachments", cfg.maxAttachments);
    setVal("zw-max-notes", cfg.maxNotes);
    setVal("zw-max-annotations", cfg.maxAnnotations);
    syncPresetFieldLock(cfg.contentPreset);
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

    const badgeEl = byId("zw-status-badge");
    if (badgeEl) {
      if (status.running) {
        const hostTag = status.allowRemote ? "0.0.0.0" : "127.0.0.1";
        badgeEl.textContent = `${hostTag}:${status.port}`;
        badgeEl.className = status.allowRemote ? "zw-badge zw-badge-warn" : "zw-badge zw-badge-ok";
      } else {
        badgeEl.textContent = status.lastError ? "Error" : "Stopped";
        badgeEl.className = "zw-badge zw-badge-err";
      }
    }

    const detailEl = byId("zw-status-detail");
    if (detailEl) {
      if (status.running) {
        detailEl.textContent =
          `Bind: ${status.bindHost}:${status.port}  |  Tools: ${status.toolCount}  |  ` +
          `Sessions: ${status.activeSessions}  |  Better BibTeX: ${status.betterBibTeX ? "Detected" : "Optional (Native OK)"}`;
      } else if (status.lastError) {
        detailEl.textContent = `Server error: ${status.lastError}`;
      } else {
        detailEl.textContent = "Server is stopped.";
      }
    }

    const snippetEl = byId("zw-snippet");
    if (snippetEl) snippetEl.textContent = buildSnippet(activeClient, cfg);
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
      if (byId("zw-stat-vectors")) {
        byId("zw-stat-vectors").textContent = `${idx.totalVectors || 0}`;
      }
      if (byId("zw-stat-dbsize")) {
        byId("zw-stat-dbsize").textContent = `${idx.dbSizeMB ?? 0} MB`;
      }
      if (byId("zw-stat-state")) {
        byId("zw-stat-state").textContent = String(prog.state || "idle");
      }

      const mismatchEl = byId("zw-mismatch-warn");
      if (mismatchEl) {
        mismatchEl.classList.toggle("show", Boolean(s.dimensionMismatch || s.modelMismatch));
      }

      const pct = prog.total > 0 ? Math.min(100, Math.round((prog.processed / prog.total) * 100)) : 0;
      if (byId("zw-progress-fill")) {
        byId("zw-progress-fill").style.width = `${pct}%`;
      }
      if (byId("zw-progress-text")) {
        const parts = [];
        if (prog.total > 0) {
          parts.push(`${prog.processed}/${prog.total} (${pct}%)`);
          parts.push(`ok=${prog.succeeded} skip=${prog.skipped} fail=${prog.failed}`);
        }
        if (prog.etaSeconds !== null && prog.etaSeconds !== undefined && prog.state === "indexing") {
          parts.push(`ETA ~${prog.etaSeconds}s`);
        }
        if (prog.currentItemTitle) {
          parts.push(prog.currentItemTitle.slice(0, 60));
        }
        if (prog.lastError) {
          parts.push(`Last error: ${prog.lastError.slice(0, 120)}`);
        }
        byId("zw-progress-text").textContent = parts.join(" · ");
      }
      if (byId("zw-db-path-info")) {
        byId("zw-db-path-info").textContent =
          `DB: ${idx.dbPath || "(not opened)"}  |  Dims: ${idx.storedDimensions || "—"}  |  ` +
          `Model: ${idx.storedModel || "—"}  |  ZH/EN: ${idx.zhVectors || 0}/${idx.enVectors || 0}`;
      }
      if (byId("zw-usage-detail")) {
        byId("zw-usage-detail").textContent =
          `Total Tokens: ${usage.totalTokens || 0} (Session: ${usage.sessionTokens || 0})  |  ` +
          `Requests: ${usage.totalRequests || 0}  |  Est. Cost: $${Number(usage.estimatedCostUsd || 0).toFixed(4)}  |  ` +
          `RPM/TPM: ${usage.currentRpm || 0}/${usage.currentTpm || 0}  |  Rate-Limit Hits: ${usage.rateLimitHits || 0}`;
      }

      if (prog.state === "indexing" || prog.state === "paused") {
        if (!pollTimer) {
          pollTimer = setInterval(refreshSemanticStats, 1200);
        }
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
      });

      document.querySelectorAll(".zw-nav-btn").forEach((btn) => {
        btn.addEventListener("click", () => setActiveTab(btn.getAttribute("data-tab") || "server"));
      });

      // Server & Remote handlers
      byId("zw-enabled")?.addEventListener("change", (e) => {
        addon.updateConfig({ enabled: Boolean(e.target.checked) });
        setTimeout(refreshUI, 250);
      });
      byId("zw-allow-remote")?.addEventListener("change", (e) => {
        addon.updateConfig({ allowRemote: Boolean(e.target.checked) });
        setTimeout(refreshUI, 250);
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

      // Content Presets handlers
      byId("zw-content-preset")?.addEventListener("change", (e) => {
        const preset = e.target.value;
        addon.updateConfig({ contentPreset: preset });
        syncPresetFieldLock(preset);
        refreshUI();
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

      // Semantic API handlers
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
      bindSem("zw-chunk-chars", "chunkChars", (v) => Math.max(200, Math.min(3000, parseInt(v || "700", 10) || 700)));
      bindSem("zw-max-chunks", "maxChunksPerItem", (v) => Math.max(1, Math.min(100, parseInt(v || "24", 10) || 24)));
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

      // Index control handlers
      byId("zw-idx-build")?.addEventListener("click", () => {
        try {
          addon.startIndexJob("build");
        } catch (err) {
          if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err);
        }
        refreshSemanticStats();
      });
      byId("zw-idx-rebuild")?.addEventListener("click", () => {
        const msg = lang === "zh" ? "确定要清空并重建全部向量索引吗？" : "Clear and rebuild the entire semantic vector index?";
        if (!window.confirm(msg)) return;
        try {
          addon.startIndexJob("rebuild");
        } catch (err) {
          if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err);
        }
        refreshSemanticStats();
      });
      byId("zw-idx-retry")?.addEventListener("click", () => {
        try {
          addon.startIndexJob("retry_failed");
        } catch (err) {
          if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err);
        }
        refreshSemanticStats();
      });
      byId("zw-idx-pause")?.addEventListener("click", () => {
        addon.pauseIndex();
        refreshSemanticStats();
      });
      byId("zw-idx-resume")?.addEventListener("click", () => {
        addon.resumeIndex();
        refreshSemanticStats();
      });
      byId("zw-idx-abort")?.addEventListener("click", () => {
        addon.abortIndex();
        refreshSemanticStats();
      });
      byId("zw-idx-clear")?.addEventListener("click", async () => {
        const msg = lang === "zh" ? "确定要清空所有向量索引数据吗？" : "Clear all stored semantic vectors?";
        if (!window.confirm(msg)) return;
        try {
          await addon.clearIndex();
        } catch (err) {
          if (byId("zw-progress-text")) byId("zw-progress-text").textContent = err?.message || String(err);
        }
        refreshSemanticStats();
      });
      byId("zw-idx-refresh")?.addEventListener("click", () => refreshSemanticStats());
      byId("zw-usage-reset")?.addEventListener("click", () => {
        const msg = lang === "zh" ? "确定要重置所有 API 用量统计吗？" : "Reset all cumulative API usage statistics?";
        if (!window.confirm(msg)) return;
        addon.resetApiUsage();
        refreshSemanticStats();
      });

      // Client snippet handlers
      document.querySelectorAll(".zw-client-tab").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeClient = btn.getAttribute("data-client") || "antigravity";
          refreshUI();
        });
      });
      byId("zw-copy-snippet")?.addEventListener("click", () => {
        const text = byId("zw-snippet")?.textContent || "";
        if (text) {
          copyToClipboard(text);
          const btn = byId("zw-copy-snippet");
          if (btn) {
            const dict = I18N[lang] || I18N.en;
            btn.textContent = dict.copied;
            setTimeout(() => {
              btn.textContent = dict.btnCopy;
            }, 1200);
          }
        }
      });

      window.addEventListener("unload", () => {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      });

      refreshUI();
      refreshSemanticStats();
    },
  };
})();
