# ZotWeave Complete Installation, Manual Setup & User Guide

English | [简体中文](./user-guide.zh-CN.md)

This guide walks through every way to install, manually configure, verify, and use **ZotWeave** on **macOS**, **Windows**, and **Linux** — from zero-clone GitHub Release bundles to full manual configuration and multi-machine LAN setups.

---

## Table of Contents

1. [How ZotWeave Works & Release Artifacts](#1-how-zotweave-works--release-artifacts)
2. [Step 1 — Install & Configure the Zotero Plugin (`.xpi`)](#2-step-1--install--configure-the-zotero-plugin-xpi)
3. [Step 2 — (Optional) Configure Local or Cloud Semantic Search](#3-step-2--optional-configure-local-or-cloud-semantic-search)
4. [Step 3 — Pair Your AI Client (Automated & Manual Setup)](#4-step-3--pair-your-ai-client-automated--manual-setup)
   - [4.1 Antigravity (+ ZotWeave Live UI)](#41-antigravity--zotweave-live-ui)
   - [4.2 DeepSeek Harness (`dsh`) (+ Native Settings & Search Card)](#42-deepseek-harness-dsh--native-settings--search-card)
   - [4.3 OpenAI Codex](#43-openai-codex)
   - [4.4 Claude Code & Claude Desktop](#44-claude-code--claude-desktop)
   - [4.5 Cursor, Windsurf, Cherry Studio & Any MCP Client](#45-cursor-windsurf-cherry-studio--any-mcp-client)
   - [4.6 Remote / LAN Setup Across Two Machines](#46-remote--lan-setup-across-two-machines)
5. [Step 4 — Daily Research Workflows & Prompt Examples](#5-step-4--daily-research-workflows--prompt-examples)
6. [Verification, Upgrading, Uninstalling & Troubleshooting](#6-verification-upgrading-uninstalling--troubleshooting)

---

## 1. How ZotWeave Works & Release Artifacts

ZotWeave has **two halves** that pair together:

1. **Server side (inside Zotero Desktop)**: `zotweave-*.xpi` runs a local MCP Streamable HTTP server (`http://127.0.0.1:23121/mcp`) directly inside Zotero 7–10. **Zotero Desktop must be open** whenever AI agents query your library.
2. **Client side (inside your AI tool)**: Native plugins/adapters that talk to `http://127.0.0.1:23121/mcp` (requiring **Node.js ≥ 18** for the zero-dependency Stdio bridge, or zero Node.js when connecting directly over Streamable HTTP or DSH's bundled runtime).

### GitHub Releases Artifact Matrix

Download pre-built artifacts from [GitHub Releases](https://github.com/SuooL/zotweave/releases):

| Artifact | Purpose | Required? |
| :--- | :--- | :--- |
| `zotweave-0.0.3.xpi` (or `zotweave.xpi`) | Zotero 7–10 Desktop plugin (MCP server + Preferences UI + Int8 semantic engine) | **Yes (always install first)** |
| `zotweave-antigravity-0.0.3.zip` (or `zotweave-antigravity.zip`) | Ready-to-unzip Antigravity native plugin (includes **ZotWeave Live** MCP App UI) | Only for Antigravity |
| `dsh-zotweave-0.0.3.tgz` (or `dsh-zotweave.tgz`) | Official DeepSeek Harness (`dsh`) plugin package (includes native Settings & Search Card) | Only for DeepSeek Harness |
| Source repository (`git clone`) | Includes one-command multi-client installer (`scripts/install.mjs`), Codex/Claude bundles, and local MPS embedding server | Optional (needed for Codex/Claude manual files or local MPS server) |

---

## 2. Step 1 — Install & Configure the Zotero Plugin (`.xpi`)

### Option A — Install Pre-Built `.xpi` (Recommended)

1. Download `zotweave-0.0.3.xpi` (or `zotweave.xpi`) from [GitHub Releases](https://github.com/SuooL/zotweave/releases).
2. Open **Zotero 7 / 8 / 9 / 10**.
3. Open **Tools → Plugins** (macOS/Linux/Windows).
4. Click the **gear icon** at the top-right → **Install Plugin From File...** → select the downloaded `.xpi`.
5. Open **Zotero Preferences / Settings → ZotWeave** and verify the top-right status pill shows **`127.0.0.1:23121`**.

### Option B — Build `.xpi` Manually from Source

Requires **Node.js ≥ 18**:

```bash
git clone https://github.com/SuooL/zotweave.git
cd zotweave
(cd zotero-plugin && npm ci)
(cd packages/live-ui && npm ci)
npm run build
```

The built plugin is written to `zotero-plugin/dist/zotweave-0.0.3.xpi` (and `zotero-plugin/dist/zotweave.xpi`). Install it in Zotero via **Tools → Plugins → Install Plugin From File...**.

### Verify Zotero Server Health

Run this in any terminal while Zotero is open:

```bash
curl -sS --noproxy '*' http://127.0.0.1:23121/health
```

Expected response:

```json
{
  "ok": true,
  "pluginVersion": "0.0.3",
  "zoteroVersion": "10.x.x",
  "bindHost": "127.0.0.1",
  "port": 23121,
  "mode": "readwrite",
  "semanticEnabled": false
}
```

### Understanding the 5 Zotero Preferences Tabs

Open **Zotero Preferences → ZotWeave**:

1. **Server & Remote**:
   - **Port**: Defaults to `23121` (avoids colliding with legacy Zotero MCP plugins on `23120`).
   - **Access Mode**: `readwrite` (full research + note/tag/DOI writing) or `readonly` (strictly blocks all mutations).
   - **Allow Trash**: Disabled by default. Even when enabled, `zotweave_trash_items` only moves items to Zotero's recoverable Trash.
   - **Allow Remote Access (`0.0.0.0`)**: Disabled by default (loopback `127.0.0.1` only). When enabled, set a **Bearer Token** to protect LAN requests.
2. **Content & Budget Presets**:
   - Choose among 5 presets (`Minimal`, `Compact`, `Standard`, `Expanded`, `Complete`) to tune default search limits, max characters per `zotweave_read_content` page, and abstract/note truncation budgets.
3. **Semantic & Embedding API**:
   - Configure any OpenAI-compatible or Ollama embedding endpoint, model name, dimensions, and chunking budget (`1200` chars / `150` overlap / `50` chunks default).
4. **Index & Stats**:
   - Inspect local Int8 SQLite index coverage (`indexedItems`, `totalVectors`, `dbSizeMB`, API tokens/calls), trigger **Incremental Build**, **Retry Failed**, **Pause/Resume**, or **Rebuild**, and configure automatic background sync (3s debounce on item/note/highlight edits).
5. **Clients & Snippets**:
   - Copy live-generated configuration snippets tailored to your current port, mode, and Bearer token for Antigravity, DeepSeek Harness, Codex, Claude, and Remote LAN clients.

---

## 3. Step 2 — (Optional) Configure Local or Cloud Semantic Search

Metadata search (`zotweave_search`) and Zotero FTS5 full-text search (`zotweave_search_fulltext`) work immediately with **zero** extra setup. Enable Semantic Search if you want cross-lingual conceptual retrieval (`zotweave_semantic_search` with Hybrid RRF) and similar-paper discovery (`zotweave_find_similar`).

### Option A — Built-In Local Apple MPS / NVIDIA CUDA Server (`BAAI/bge-m3`, Zero Cloud Cost)

```bash
# 1. Create a Python virtual environment (Python 3.10+ recommended)
python3 -m venv ~/.zotweave-embed-venv
source ~/.zotweave-embed-venv/bin/activate
pip install torch transformers fastapi uvicorn

# 2. Start in foreground (default port 11435, auto-unloads weights after 600s idle)
python3 scripts/local-embed-server.py --model BAAI/bge-m3 --port 11435 --idle-unload 600
```

- **macOS background LaunchAgent (auto-starts on login)**:
  ```bash
  npm run embed:service:install
  npm run embed:service:status
  ```
- **Linux systemd user service (manual)**:
  Create `~/.config/systemd/user/zotweave-embed.service`:
  ```ini
  [Unit]
  Description=ZotWeave Local Embedding Server

  [Service]
  ExecStart=%h/.zotweave-embed-venv/bin/python %h/zotweave/scripts/local-embed-server.py --model BAAI/bge-m3 --port 11435 --idle-unload 600
  Restart=on-failure

  [Install]
  WantedBy=default.target
  ```
  Then run `systemctl --user enable --now zotweave-embed`.
- In **Zotero Preferences → ZotWeave → Semantic & API**, click **`Local MPS (bge-m3)`** (`http://127.0.0.1:11435/v1`), click **Test Connection**, then go to **Index & Stats → Build Incremental Index**.

### Option B — Ollama (`http://127.0.0.1:11434/v1`)

```bash
ollama pull bge-m3
```

In **Zotero Preferences → ZotWeave → Semantic & API**, select the **Ollama** preset (`http://127.0.0.1:11434/v1`, model `bge-m3`), test connection, and build the index.

### Option C — Cloud or LAN OpenAI-Compatible API

In **Semantic & API**, enter your endpoint URL (e.g. SiliconFlow `https://api.siliconflow.cn/v1`, OpenAI `https://api.openai.com/v1`, or LAN vLLM/Xinference), API key, and model name (e.g. `BAAI/bge-m3` or `text-embedding-3-small`).

---

## 4. Step 3 — Pair Your AI Client (Automated & Manual Setup)

### 4.1 Antigravity (+ ZotWeave Live UI)

#### Automated Install (Recommended — from repo)

```bash
git clone https://github.com/SuooL/zotweave.git
cd zotweave
node scripts/install.mjs --target antigravity
```

This automatically copies `plugins/antigravity/` to `~/.gemini/config/plugins/zotweave/` and writes the stable absolute `node` binary path (e.g. `/opt/homebrew/bin/node` on Apple Silicon macOS) into `mcp_config.json`.

#### Manual Install (No `git clone` — Release ZIP)

1. Download `zotweave-antigravity-0.0.3.zip` (or `zotweave-antigravity.zip`) from [GitHub Releases](https://github.com/SuooL/zotweave/releases).
2. Extract it into:
   - **macOS / Linux**: `~/.gemini/config/plugins/zotweave/`
   - **Windows**: `%USERPROFILE%\.gemini\config\plugins\zotweave\`
3. Verify the folder contains `plugin.json`, `mcp_config.json`, `bridge/zotweave-mcp-bridge.mjs`, `ui/app.html`, `skills/zotweave/SKILL.md`, and `rules/AGENTS.md`.
4. Open `mcp_config.json` and check `"command"`:
   ```json
   {
     "mcpServers": {
       "zotweave": {
         "command": "node",
         "args": [
           "${PLUGIN_ROOT}/bridge/zotweave-mcp-bridge.mjs",
           "--enable-ui",
           "--data-dir=${PLUGIN_DATA}"
         ],
         "env": {
           "ZOTWEAVE_URL": "http://127.0.0.1:23121/mcp",
           "ZOTWEAVE_MODE": "readwrite"
         }
       }
     }
   }
   ```
   - **Apple Silicon macOS tip**: If Antigravity GUI cannot find `node` on PATH, replace `"node"` with `"/opt/homebrew/bin/node"` (or check `which node` in Terminal).
   - **Remote / Bearer token**: Add `"ZOTWEAVE_TOKEN": "<your-token>"` inside `"env"` and update `"ZOTWEAVE_URL"`.
   - **Direct Streamable HTTP (no bridge, no ZotWeave Live UI)**: Replace the server entry with `{"url": "http://127.0.0.1:23121/mcp"}`.

#### How to Use in Antigravity

Antigravity hot-loads `~/.gemini/config/plugins/zotweave/` automatically (no restart required):
- **Left Sidebar**: Open **`ZotWeave Live`** for the full-page literature dashboard, interactive search workbench, and index monitor.
- **Conversation Side Pane**: Click **`+` → `ZotWeave Live`** (or ask *"Open ZotWeave Live"*) to view papers touched in the current project and click **Attach to Chat**, **Ask Agent to Read**, or **Open in Zotero**.
- **Plugin Manager**: Open **Customizations → Plugins → Installed → `ZotWeave`** to inspect or toggle.

---

### 4.2 DeepSeek Harness (`dsh`) (+ Native Settings & Search Card)

#### Option A — Official One-Line Install from GitHub Releases (No `git clone`)

Run for whichever DSH profile(s) you use (`desktop`, `web`, `headless`, `tui`):

```bash
# macOS / Linux
dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
dsh plugin --profile web add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
dsh plugin --profile headless add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
```

On **Windows PowerShell** (using DSH Desktop's bundled CLI):

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
```

Then **restart DeepSeek Harness** (or restart `dsh web`), open the **Plugins** page on the left sidebar, and switch **`ZotWeave`** **ON**.

#### Option B — Automated Local Repo Install (Installs & Auto-Enables All Profiles)

```bash
git clone https://github.com/SuooL/zotweave.git
cd zotweave
node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless
```

This runs `dsh plugin add file:...`, automatically appends `"dsh-zotweave"` to `dsh.profile.bundles`, and migrates away any legacy configuration blocks.

#### Option C — Full Manual / Offline DSH Setup

1. Download `dsh-zotweave-0.0.3.tgz` (or use a local clone path `packages/dsh-zotweave`) and install offline:
   ```bash
   dsh plugin --profile desktop add /path/to/dsh-zotweave-0.0.3.tgz
   ```
2. **Manually enable the bundle** (useful for `headless` or scripted setup without clicking the GUI toggle): edit `~/.dsh/profiles/<profile>/package.json` and append `"dsh-zotweave"` to `dsh.profile.bundles`:
   ```json
   {
     "dependencies": {
       "dsh-zotweave": "..."
     },
     "dsh": {
       "profile": {
         "bundles": [
           "@deepseek-ai/dsh-base",
           "@deepseek-ai/dsh-web-app",
           "dsh-zotweave"
         ]
       }
     }
   }
   ```
3. *(Optional)* **Manual config override** in `~/.dsh/profiles/<profile>/cordis.patch.yml` (do **NOT** wrap in `- insert:` — the bundle's own patch already inserts `id: zotweave`):
   ```yaml
   - id: zotweave
     name: "dsh-zotweave"
     config:
       endpoint: "http://127.0.0.1:23121/mcp"
       mode: "readwrite" # or "readonly"
       token: ""
       timeoutMs: 30000
       enableLibrary: true
       enableSearch: true
       enableRead: true
       enableCitation: true
       enableSemantic: true
       enableWrite: true
       enableTrash: false
   ```
4. Restart DeepSeek Harness. Click **`ZotWeave`** inside the **Plugins** page to access the native live card (Zotero status KPIs, Int8 semantic index controls, quick Zotero search with Key/BibTeX copy, hot-reloading settings, and live session call feed).

---

### 4.3 OpenAI Codex

#### Automated Install

```bash
node scripts/install.mjs --target codex
```

#### Manual Install

1. Copy the skill and zero-dependency bridge from this repo:
   ```bash
   mkdir -p ~/.codex/skills/zotweave ~/.codex/zotweave-bridge
   cp -R plugins/codex/skills/zotweave/* ~/.codex/skills/zotweave/
   cp -R plugins/codex/bridge/* ~/.codex/zotweave-bridge/
   ```
2. Add the MCP server entry to `~/.codex/config.toml`:
   - **Stdio Bridge mode (Recommended — immune to `HTTP_PROXY` and supports `ZOTWEAVE_MODE`/`ZOTWEAVE_TOKEN`)**:
     ```toml
     [mcp_servers.zotweave]
     command = "node"
     args = ["/Users/<you>/.codex/zotweave-bridge/zotweave-mcp-bridge.mjs"]
     startup_timeout_sec = 30

     [mcp_servers.zotweave.env]
     ZOTWEAVE_URL = "http://127.0.0.1:23121/mcp"
     ZOTWEAVE_MODE = "readwrite"
     ```
   - **Direct Streamable HTTP mode (Zero Node.js required)**:
     ```toml
     [mcp_servers.zotweave]
     url = "http://127.0.0.1:23121/mcp"
     # Optional if Bearer token is enabled in Zotero:
     # http_headers = { Authorization = "Bearer <your-token>" }
     ```
3. Restart Codex and verify `zotweave_*` tools are available.

---

### 4.4 Claude Code & Claude Desktop

#### Automated Install (Claude Code)

```bash
node scripts/install.mjs --target claude
```

#### Manual Install — Claude Code CLI

1. Copy the skill (optional but recommended for token-efficient reading rules):
   ```bash
   mkdir -p ~/.claude/skills/zotweave
   cp -R plugins/claude/skills/zotweave/* ~/.claude/skills/zotweave/
   ```
2. Register the MCP server:
   - **Direct Streamable HTTP (Fastest, zero files needed)**:
     ```bash
     claude mcp add --scope user --transport http zotweave http://127.0.0.1:23121/mcp
     # With Bearer token:
     # claude mcp add --scope user --transport http zotweave http://127.0.0.1:23121/mcp --header "Authorization: Bearer <token>"
     ```
   - **Stdio Bridge mode (Proxy-immune)**:
     ```bash
     mkdir -p ~/.claude/zotweave-bridge
     cp -R plugins/claude/bridge/* ~/.claude/zotweave-bridge/
     claude mcp add --scope user zotweave -e ZOTWEAVE_URL=http://127.0.0.1:23121/mcp -- node ~/.claude/zotweave-bridge/zotweave-mcp-bridge.mjs
     ```

#### Manual Install — Claude Desktop

1. Copy `plugins/claude/bridge/` to a permanent folder (e.g. `~/.zotweave-bridge/`).
2. Edit Claude Desktop's config file:
   - **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
   - **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
   - **Linux**: `~/.config/Claude/claude_desktop_config.json`
3. Add `"zotweave"` under `"mcpServers"`:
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
   *(On Windows/Linux use `"node"` or your full Node path.)* Restart Claude Desktop.

---

### 4.5 Cursor, Windsurf, Cherry Studio & Any MCP Client

ZotWeave speaks standard **MCP Streamable HTTP (`2025-03-26`)** and also ships a zero-dependency **Stdio bridge**:

- **Streamable HTTP URL**: `http://127.0.0.1:23121/mcp`
- **Universal Stdio MCP command** (for clients that only support Stdio MCP):
  ```json
  {
    "command": "node",
    "args": ["/absolute/path/to/zotweave/packages/mcp-bridge/bin/zotweave-mcp-bridge.mjs"],
    "env": {
      "ZOTWEAVE_URL": "http://127.0.0.1:23121/mcp",
      "ZOTWEAVE_MODE": "readwrite"
    }
  }
  ```

---

### 4.6 Remote / LAN Setup Across Two Machines

Suppose Zotero runs on your workstation (`192.168.1.50`) and your AI agent runs on your laptop:

1. On the Zotero workstation, open **Zotero Preferences → ZotWeave → Server & Remote**:
   - Enable **Allow remote access (`0.0.0.0`)**.
   - Generate or enter a strong **Bearer Token** (required for all non-loopback traffic).
   - Ensure your OS firewall allows TCP `23121` on your trusted LAN/VPN interface.
2. On the client machine, configure your client with:
   - `ZOTWEAVE_URL=http://192.168.1.50:23121/mcp`
   - `ZOTWEAVE_TOKEN=<your-token>`
   - Or via installer: `node scripts/install.mjs --target antigravity,dsh,codex --url http://192.168.1.50:23121/mcp --token <your-token>`

---

## 5. Step 4 — Daily Research Workflows & Prompt Examples

Once installed, simply talk naturally to your AI agent:

- **Conceptual & Hybrid Literature Search**:
  > *"Search my Zotero library using hybrid semantic search for papers on multimodal pathology foundation models published after 2023, and summarize the top 5."*
- **Targeted Deep Reading (Token-Efficient)**:
  > *"Inspect item `ABCD1234`, show my verbatim PDF highlights first, then read pages 4–6 of the main PDF for the ablation study."*
- **Comparing Main Paper vs. Supplementary Material**:
  > *"List all attachments of item `ABCD1234` and read pages 1–3 of the supplementary PDF to extract the training hyperparameters."*
- **Writing with Accurate Citations**:
  > *"Find the 3 papers in my 'Spatial Transcriptomics' collection that evaluate cell segmentation, compare their benchmarks in a table, and export BibTeX entries for all 3."*
- **Importing & Organizing Papers**:
  > *"Import DOI `10.1038/s41586-024-07441-w` into my `Foundation Models` collection, tag it `to-read` and `nature-2024`, and attach a structured Markdown summary note."*

---

## 6. Verification, Upgrading, Uninstalling & Troubleshooting

### One-Command Health Check

```bash
npm run doctor
npm test
npm run test:live   # Requires Zotero running with ZotWeave enabled
```

### Upgrading

- **Zotero Plugin**: Download the newest `zotweave-*.xpi` and install via **Tools → Plugins → Install Plugin From File...** (settings and your local Int8 vector index are preserved).
- **Antigravity**: Re-run `node scripts/install.mjs --target antigravity` (or extract the new ZIP over `~/.gemini/config/plugins/zotweave/`).
- **DeepSeek Harness**:
  ```bash
  dsh plugin --profile desktop remove dsh-zotweave
  dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  ```
  *(Or re-run `node scripts/install.mjs --target dsh` from a pulled repo.)*

### Uninstalling

```bash
# Uninstall specific client(s)
node scripts/install.mjs --target antigravity --uninstall
node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless --uninstall
node scripts/install.mjs --target codex --uninstall
node scripts/install.mjs --target claude --uninstall
```

Remove the Zotero plugin from **Zotero → Tools → Plugins → ZotWeave → Remove**.

### Troubleshooting FAQ

| Symptom | Cause & Fix |
| :--- | :--- |
| **`spawn node ENOENT`** in Antigravity / Claude Desktop on macOS | GUI apps on macOS don't inherit Homebrew's shell `PATH`. Set `"command"` to `"/opt/homebrew/bin/node"` (Apple Silicon) or `"/usr/local/bin/node"` (Intel), or use `node scripts/install.mjs`. |
| **`Zotero is offline` / `ECONNREFUSED 127.0.0.1:23121`** | Confirm Zotero Desktop is running and **Preferences → ZotWeave** shows `127.0.0.1:23121`. Test with `curl --noproxy '*' http://127.0.0.1:23121/health`. |
| **`HTTP 401 Unauthorized` or `HTTP 403 Forbidden`** | `401`: Zotero has a Bearer Token enabled — set matching `ZOTWEAVE_TOKEN` / `token` on the client. `403`: Non-loopback Host/Origin blocked — enable **Allow remote access** in Zotero if connecting over LAN. |
| **Plugin doesn't appear in DeepSeek Harness Plugins page** | Make sure you installed via `dsh plugin --profile desktop add ...` (not manual `node_modules` copy), **restart DeepSeek Harness**, and check `~/.dsh/profiles/desktop/package.json` includes `"dsh-zotweave"` in `dependencies` and `dsh.profile.bundles`. |
| **Semantic API Test fails on port `11434`** | Port `11434` is Ollama's default. If using ZotWeave's built-in local MPS/CUDA server (`scripts/local-embed-server.py`), click the **`Local MPS (bge-m3)`** preset which uses **`http://127.0.0.1:11435/v1`**. |
| **`HTTP_PROXY` / VPN breaks local `curl`** | ZotWeave's Node clients bypass system proxies automatically via `node:http`. For manual `curl` diagnostics, pass `--noproxy '*'`. |
