# ZotWeave for OpenAI Codex

Connect **OpenAI Codex** to your local **Zotero 7–10** library via [ZotWeave](https://github.com/SuooL/zotweave) — 23 tools for metadata, FTS5 full-text, local Int8 semantic search, paged PDF reading, BibTeX/CSL citations, and safe library writes.

## Prerequisites

1. **Zotero 7–10 Desktop** running with the **ZotWeave `.xpi`** plugin (`http://127.0.0.1:23121/mcp`).
2. **Node.js ≥ 18** (for the Stdio bridge; not needed for Direct Streamable HTTP mode).

## Automated Installation

```bash
node scripts/install.mjs --target codex
```

## Manual Installation

1. Copy the skill and bridge files:
   ```bash
   mkdir -p ~/.codex/skills/zotweave ~/.codex/zotweave-bridge
   cp -R plugins/codex/skills/zotweave/* ~/.codex/skills/zotweave/
   cp -R plugins/codex/bridge/* ~/.codex/zotweave-bridge/
   ```
2. Add `[mcp_servers.zotweave]` to `~/.codex/config.toml`:

   **Stdio Bridge (Recommended — immune to `HTTP_PROXY`):**
   ```toml
   [mcp_servers.zotweave]
   command = "node"
   args = ["/Users/<you>/.codex/zotweave-bridge/zotweave-mcp-bridge.mjs"]
   startup_timeout_sec = 30

   [mcp_servers.zotweave.env]
   ZOTWEAVE_URL = "http://127.0.0.1:23121/mcp"
   ZOTWEAVE_MODE = "readwrite"
   # ZOTWEAVE_TOKEN = "<optional-bearer-token>"
   ```

   **Direct Streamable HTTP (Zero Node.js required):**
   ```toml
   [mcp_servers.zotweave]
   url = "http://127.0.0.1:23121/mcp"
   # http_headers = { Authorization = "Bearer <optional-bearer-token>" }
   ```
3. Restart Codex.

## Uninstall

```bash
node scripts/install.mjs --target codex --uninstall
```

Full documentation: [docs/user-guide.md](../../docs/user-guide.md) | [docs/user-guide.zh-CN.md](../../docs/user-guide.zh-CN.md)
