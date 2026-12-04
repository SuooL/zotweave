# ZotWeave for Claude Code & Claude Desktop

Connect **Claude Code** or **Claude Desktop** to your local **Zotero 7–10** library via [ZotWeave](https://github.com/SuooL/zotweave) — 23 tools for metadata, FTS5 full-text, local Int8 semantic search, paged PDF reading, BibTeX/CSL citations, and safe library writes.

## Prerequisites

1. **Zotero 7–10 Desktop** running with the **ZotWeave `.xpi`** plugin (`http://127.0.0.1:23121/mcp`).
2. **Node.js ≥ 18** (only needed for Stdio bridge / Claude Desktop; Claude Code HTTP mode needs no Node.js).

## Automated Installation (Claude Code)

```bash
node scripts/install.mjs --target claude
```

## Manual Installation — Claude Code CLI

1. *(Optional)* Copy the ZotWeave skill:
   ```bash
   mkdir -p ~/.claude/skills/zotweave
   cp -R plugins/claude/skills/zotweave/* ~/.claude/skills/zotweave/
   ```
2. Add the MCP server:
   - **Direct Streamable HTTP (Fastest)**:
     ```bash
     claude mcp add --scope user --transport http zotweave http://127.0.0.1:23121/mcp
     ```
   - **Stdio Bridge (Proxy-immune)**:
     ```bash
     mkdir -p ~/.claude/zotweave-bridge
     cp -R plugins/claude/bridge/* ~/.claude/zotweave-bridge/
     claude mcp add --scope user zotweave -e ZOTWEAVE_URL=http://127.0.0.1:23121/mcp -- node ~/.claude/zotweave-bridge/zotweave-mcp-bridge.mjs
     ```

## Manual Installation — Claude Desktop

1. Copy `plugins/claude/bridge/` to a permanent folder (e.g. `~/.zotweave-bridge/`).
2. Edit your `claude_desktop_config.json`:
   - **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
   - **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
   - **Linux**: `~/.config/Claude/claude_desktop_config.json`
3. Add:
   ```json
   {
     "mcpServers": {
       "zotweave": {
         "command": "/opt/homebrew/bin/node",
         "args": ["/Users/<you>/.zotweave-bridge/zotweave-mcp-bridge.mjs"],
         "env": {
           "ZOTWEAVE_URL": "http://127.0.0.1:23121/mcp",
           "ZOTWEAVE_MODE": "readwrite"
         }
       }
     }
   }
   ```
   *(Replace `"command"` with `"node"` on Windows/Linux or your `which node` path.)* Restart Claude Desktop.

## Uninstall

```bash
node scripts/install.mjs --target claude --uninstall
```

Full documentation: [docs/user-guide.md](../../docs/user-guide.md) | [docs/user-guide.zh-CN.md](../../docs/user-guide.zh-CN.md)
