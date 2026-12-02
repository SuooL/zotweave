/* global Zotero, document, window, Components */

(function () {
  let activeClient = "antigravity";

  function byId(id) {
    return document.getElementById(id);
  }

  function buildSnippet(client, port, token) {
    const url = `http://127.0.0.1:${port}/mcp`;
    if (client === "antigravity") {
      const cfg = {
        mcpServers: {
          zotweave: {
            url,
          },
        },
      };
      return JSON.stringify(cfg, null, 2);
    }
    if (client === "dsh") {
      const lines = [
        "# ~/.dsh/profiles/<headless|desktop|web>/cordis.patch.yml",
        "- insert:",
        "    - id: zotweave",
        '      name: "dsh-zotweave"',
        "      config:",
        `        endpoint: ${JSON.stringify(url)}`,
        '        mode: "readwrite"',
      ];
      if (token) lines.push(`        token: ${JSON.stringify(token)}`);
      return lines.join("\n");
    }
    if (client === "claude") {
      const headerFlag = token ? ` --header "Authorization: Bearer ${token}"` : "";
      return `claude mcp add --transport http zotweave ${url}${headerFlag}`;
    }
    if (client === "codex") {
      const lines = [
        "# ~/.codex/config.toml",
        "[mcp_servers.zotweave]",
        `url = "${url}"`,
      ];
      if (token) {
        lines.push(`http_headers = { Authorization = "Bearer ${token}" }`);
      }
      return lines.join("\n");
    }
    return url;
  }

  function refreshUI() {
    const addon = Zotero.ZotWeave;
    if (!addon) return;
    const cfg = addon.getConfig();
    const status = addon.getStatus();

    const enabledEl = byId("zw-enabled");
    const portEl = byId("zw-port");
    const modeEl = byId("zw-mode");
    const trashEl = byId("zw-allow-trash");
    const tokenEl = byId("zw-token");
    const badgeEl = byId("zw-status-badge");
    const detailEl = byId("zw-status-detail");
    const snippetEl = byId("zw-snippet");

    if (enabledEl) enabledEl.checked = Boolean(cfg.enabled);
    if (portEl && document.activeElement !== portEl) portEl.value = String(cfg.port);
    if (modeEl) modeEl.value = cfg.mode;
    if (trashEl) trashEl.checked = Boolean(cfg.allowTrash);
    if (tokenEl && document.activeElement !== tokenEl) tokenEl.value = cfg.authToken || "";

    if (badgeEl) {
      if (status.running) {
        badgeEl.textContent = `Running :${status.port}`;
        badgeEl.className = "zw-badge zw-badge-ok";
      } else {
        badgeEl.textContent = status.lastError ? "Error" : "Stopped";
        badgeEl.className = "zw-badge zw-badge-err";
      }
    }

    if (detailEl) {
      if (status.running) {
        detailEl.textContent =
          `Endpoint: ${status.endpoint}  |  Tools: ${status.toolCount}  |  ` +
          `Sessions: ${status.activeSessions}  |  Better BibTeX: ${status.betterBibTeX ? "Detected" : "Not installed"}`;
      } else if (status.lastError) {
        detailEl.textContent = `Server error: ${status.lastError}`;
      } else {
        detailEl.textContent = "Server is stopped. Check 'Enable local Streamable HTTP MCP server' to start.";
      }
    }

    if (snippetEl) {
      snippetEl.textContent = buildSnippet(activeClient, cfg.port, cfg.authToken);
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

      byId("zw-enabled")?.addEventListener("change", (e) => {
        addon.updateConfig({ enabled: Boolean(e.target.checked) });
        setTimeout(refreshUI, 250);
      });

      byId("zw-restart")?.addEventListener("click", () => {
        const portVal = parseInt(byId("zw-port")?.value || "23121", 10);
        if (Number.isInteger(portVal) && portVal >= 1024 && portVal <= 65535) {
          addon.updateConfig({ port: portVal });
        }
        addon.restartServer();
        setTimeout(refreshUI, 200);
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
        for (let i = 0; i < 28; i += 1) {
          tok += chars[Math.floor(Math.random() * chars.length)];
        }
        addon.updateConfig({ authToken: tok });
        if (byId("zw-token")) byId("zw-token").value = tok;
        refreshUI();
      });

      document.querySelectorAll(".zw-tab").forEach((btn) => {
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
            btn.textContent = "Copied!";
            setTimeout(() => {
              btn.textContent = "Copy";
            }, 1200);
          }
        }
      });

      refreshUI();
    },
  };
})();
