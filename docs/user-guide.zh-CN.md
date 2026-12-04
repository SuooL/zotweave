# ZotWeave 完整安装、手动配置与使用指南

[English](./user-guide.md) | 简体中文

本文档面向所有开源用户，提供 **macOS / Windows / Linux** 下从零安装、**手动配置**、局域网跨机访问、日常科研用法到排错体检的全流程说明。

---

## 目录

1. [系统组成与 Release 产物说明](#1-系统组成与-release-产物说明)
2. [第 1 步：安装与配置 Zotero 插件（`.xpi`）](#2-第-1-步安装与配置-zotero-插件xpi)
3. [第 2 步：（可选）配置本地或云端语义检索](#3-第-2-步可选配置本地或云端语义检索)
4. [第 3 步：接入你的 AI 客户端（自动安装 + 手动安装）](#4-第-3-步接入你的-ai-客户端自动安装--手动安装)
   - [4.1 Antigravity（含 ZotWeave Live 交互界面）](#41-antigravity含-zotweave-live-交互界面)
   - [4.2 DeepSeek Harness (`dsh`)（含原生设置与检索卡片）](#42-deepseek-harness-dsh含原生设置与检索卡片)
   - [4.3 OpenAI Codex](#43-openai-codex)
   - [4.4 Claude Code 与 Claude Desktop](#44-claude-code-与-claude-desktop)
   - [4.5 Cursor、Windsurf、Cherry Studio 等通用 MCP 客户端](#45-cursorwindsurfcherry-studio-等通用-mcp-客户端)
   - [4.6 局域网 / 跨机远程对接配置](#46-局域网--跨机远程对接配置)
5. [第 4 步：日常科研工作流与 Prompt 示例](#5-第-4-步日常科研工作流与-prompt-示例)
6. [验证体检、升级、卸载与常见问题排错](#6-验证体检升级卸载与常见问题排错)

---

## 1. 系统组成与 Release 产物说明

ZotWeave 由**成对协同的两部分**组成：

1. **Zotero 服务端（运行在 Zotero 桌面端内）**：安装 `zotweave-*.xpi` 后，会在本地 Zotero 7–10 内启动标准的 MCP Streamable HTTP 服务（默认 `http://127.0.0.1:23121/mcp`）。**AI 调用文献库时，需保持 Zotero 桌面端处于打开状态**。
2. **AI 客户端插件/适配器**：对接本地 `http://127.0.0.1:23121/mcp`（使用零依赖 Stdio 桥接器需本机有 **Node.js ≥ 18**；若使用 HTTP 直连或 DeepSeek Harness 内置运行时，则无需单独安装 Node.js）。

### GitHub Releases 产物对照表

在 [GitHub Releases](https://github.com/SuooL/zotweave/releases) 可按需直接下载预构建安装包（无需自己编译）：

| 发布产物 | 用途说明 | 是否必需 |
| :--- | :--- | :--- |
| `zotweave-0.0.3.xpi`（或 `zotweave.xpi`） | Zotero 7–10 插件本体（MCP 服务端 + 5 标签设置面板 + 本地 Int8 语义引擎） | **必需（第一步先装它）** |
| `zotweave-antigravity-0.0.3.zip`（或 `zotweave-antigravity.zip`） | Antigravity 原生插件压缩包（内置 **ZotWeave Live** 交互面板，解压即用） | 仅 Antigravity 用户 |
| `dsh-zotweave-0.0.3.tgz`（或 `dsh-zotweave.tgz`） | DeepSeek Harness (`dsh`) 官方标准插件包（内置原生设置与快速检索卡片） | 仅 DeepSeek Harness 用户 |
| 源码仓库（`git clone`） | 包含全端自动安装脚本（`scripts/install.mjs`）、Codex/Claude 桥接包与本地 MPS 向量服务脚本 | 可选（Codex/Claude 手动部署或本地 MPS 向量服务需使用） |

---

## 2. 第 1 步：安装与配置 Zotero 插件（`.xpi`）

### 方式 A：直接下载预构建 `.xpi`（推荐）

1. 前往 [GitHub Releases](https://github.com/SuooL/zotweave/releases) 下载 `zotweave-0.0.3.xpi`（或 `zotweave.xpi`）。
2. 打开 **Zotero 7 / 8 / 9 / 10**。
3. 点击菜单栏 **工具 → 插件**（Tools → Plugins）。
4. 点击右上角 **齿轮图标 → 从文件安装插件...**，选择下载的 `.xpi` 文件。
5. 打开 **Zotero 设置 → ZotWeave**，确认右上角状态胶囊显示 **`127.0.0.1:23121`**。

### 方式 B：从源码手动构建 `.xpi`

需要本机安装 **Node.js ≥ 18**：

```bash
git clone https://github.com/SuooL/zotweave.git
cd zotweave
(cd zotero-plugin && npm ci)
(cd packages/live-ui && npm ci)
npm run build
```

构建完成后会在 `zotero-plugin/dist/` 生成 `zotweave-0.0.3.xpi` 与 `zotweave.xpi`，按上述步骤在 Zotero 中「从文件安装插件」即可。

### 验证 Zotero 服务端是否就绪

在保持 Zotero 打开的状态下，任意终端执行：

```bash
curl -sS --noproxy '*' http://127.0.0.1:23121/health
```

看到如下 JSON 即表示服务端完全正常：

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

### Zotero 5 标签设置面板说明

进入 **Zotero 设置 → ZotWeave**：

1. **服务器与远程（Server & Remote）**：
   - **监听端口**：默认 `23121`（避开旧版 Zotero MCP 常用的 `23120`，方便并行对比测试）。
   - **访问模式**：`readwrite`（读写全功能）或 `readonly`（彻底禁止一切新增/修改/删除操作）。
   - **允许移入回收站**：默认关闭；即便开启，`zotweave_trash_items` 也只移入 Zotero 可恢复回收站，永不执行硬删除。
   - **允许远程访问（`0.0.0.0`）**：默认关闭（仅限本机 `127.0.0.1`）；若需局域网跨机访问，开启后请务必设置 **Bearer Token**。
2. **内容与 Token 预设（Content & Budget）**：
   - 提供 `极简 / 紧凑 / 标准 / 扩展 / 完整` 5 档预设，控制默认搜索条数、单次 `zotweave_read_content` 分页字符数以及摘要/笔记长度。
3. **语义与 API（Semantic & API）**：
   - 支持本地 Apple MPS / CUDA 服务、Ollama、SiliconFlow、OpenAI 或内网 vLLM/Xinference，并可调整文本分块预算（默认 `1200` 字符 / `150` 重叠 / 单篇 `50` 块）。
4. **索引与统计（Index & Stats）**：
   - 查看本地非云盘 Int8 向量库覆盖进度、向量条数、占用体积（MB）与 API 用量，支持一键增量构建、重试失败项、暂停/继续、全量重建，以及文献/笔记/高亮变更后 3 秒防抖自动同步。
5. **客户端配置（Clients & Snippets）**：
   - 自动根据你当前的端口、权限模式与 Bearer Token 生成 Antigravity、DeepSeek Harness、Codex、Claude 与远程访问配置片段，一键复制。

---

## 3. 第 2 步：（可选）配置本地或云端语义检索

元数据搜索（`zotweave_search`）与 Zotero 原生 FTS5 全文搜索（`zotweave_search_fulltext`）**零额外依赖，装完即用**。如果你需要中英跨语言概念检索（`zotweave_semantic_search` + 混合 RRF）和相似文献发现（`zotweave_find_similar`），可任选以下一种向量服务：

### 方式 A：自带本地 Apple MPS / NVIDIA CUDA 向量服务（`BAAI/bge-m3`，零云端费用）

```bash
# 1. 创建 Python 虚拟环境（建议 Python 3.10+）
python3 -m venv ~/.zotweave-embed-venv
source ~/.zotweave-embed-venv/bin/activate
pip install torch transformers fastapi uvicorn

# 2. 前台运行（默认端口 11435，空闲 600 秒自动卸载权重释放显存/内存）
python3 scripts/local-embed-server.py --model BAAI/bge-m3 --port 11435 --idle-unload 600
```

- **macOS 一键安装开机自启 LaunchAgent**：
  ```bash
  npm run embed:service:install
  npm run embed:service:status
  ```
- **Linux 手动配置 systemd 用户服务**：
  新建 `~/.config/systemd/user/zotweave-embed.service`：
  ```ini
  [Unit]
  Description=ZotWeave Local Embedding Server

  [Service]
  ExecStart=%h/.zotweave-embed-venv/bin/python %h/zotweave/scripts/local-embed-server.py --model BAAI/bge-m3 --port 11435 --idle-unload 600
  Restart=on-failure

  [Install]
  WantedBy=default.target
  ```
  执行 `systemctl --user enable --now zotweave-embed` 启动。
- 随后在 **Zotero 设置 → ZotWeave → 语义与 API** 点击 **`Local MPS (bge-m3)`** 预设（`http://127.0.0.1:11435/v1`），点 **测试连接**，再到 **索引与统计** 点击 **构建增量索引**。

### 方式 B：Ollama（`http://127.0.0.1:11434/v1`）

```bash
ollama pull bge-m3
```

在 **Zotero 设置 → ZotWeave → 语义与 API** 选择 **Ollama** 预设（`http://127.0.0.1:11434/v1`，模型 `bge-m3`），测试连接后构建索引即可。

### 方式 C：云端或内网 OpenAI 兼容 Embedding API

在 **语义与 API** 填入任意兼容端点（如 SiliconFlow `https://api.siliconflow.cn/v1`、OpenAI `https://api.openai.com/v1`、内网 vLLM/Xinference）、API Key 与模型名（如 `BAAI/bge-m3` 或 `text-embedding-3-small`）。

---

## 4. 第 3 步：接入你的 AI 客户端（自动安装 + 手动安装）

### 4.1 Antigravity（含 ZotWeave Live 交互界面）

#### 自动安装（推荐，从仓库一键完成）

```bash
git clone https://github.com/SuooL/zotweave.git
cd zotweave
node scripts/install.mjs --target antigravity
```

脚本会自动将 `plugins/antigravity/` 安装到 `~/.gemini/config/plugins/zotweave/`，并在 macOS 下自动写入稳定的 `node` 绝对路径（如 `/opt/homebrew/bin/node`）。

#### 手动安装（免 `git clone`，直接下载 Release 压缩包）

1. 从 [GitHub Releases](https://github.com/SuooL/zotweave/releases) 下载 `zotweave-antigravity-0.0.3.zip`（或 `zotweave-antigravity.zip`）。
2. 将压缩包内容完整解压到：
   - **macOS / Linux**：`~/.gemini/config/plugins/zotweave/`
   - **Windows**：`%USERPROFILE%\.gemini\config\plugins\zotweave\`
3. 确认解压目录下包含 `plugin.json`、`mcp_config.json`、`bridge/zotweave-mcp-bridge.mjs`、`ui/app.html`、`skills/zotweave/SKILL.md` 与 `rules/AGENTS.md`。
4. 检查并按需编辑 `mcp_config.json`：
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
   - **Apple Silicon macOS 注意**：如果 Antigravity 图形界面报错找不到 `node`，请把 `"command"` 改为 `"/opt/homebrew/bin/node"`（可在终端运行 `which node` 查看实际路径）。
   - **远程/鉴权**：在 `"env"` 中补充 `"ZOTWEAVE_TOKEN": "<你的令牌>"` 并修改 `"ZOTWEAVE_URL"`。
   - **纯 Streamable HTTP 直连（无需 Node，但无 ZotWeave Live 界面）**：可将 `zotweave` 配置简化为 `{"url": "http://127.0.0.1:23121/mcp"}`。

#### 在 Antigravity 中使用

Antigravity 会自动发现并热加载该插件，**无需重启**：
- **左侧全局边栏**：点击 **`ZotWeave Live`** 一级入口打开全页文献看板、Zotero 实时检索台与索引监控。
- **会话右侧边栏**：点击右侧 **`+` → `ZotWeave Live`**（或在对话中说「打开 ZotWeave Live」），实时追踪本项目触达文献，使用 **「附加到对话」** / **「让 Agent 精读」** / **「在 Zotero 中打开」**。
- **插件管理**：进入 **Customizations → Plugins → Installed → `ZotWeave`** 查看或启停。

---

### 4.2 DeepSeek Harness (`dsh`)（含原生设置与检索卡片）

#### 方式 A：一行命令从 GitHub Releases 官方安装（免 `git clone`，推荐）

按你实际使用的 DSH 运行模式（`desktop` / `web` / `headless` / `tui`）执行对应命令：

```bash
# macOS / Linux
dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
dsh plugin --profile web add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
dsh plugin --profile headless add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
```

**Windows PowerShell**（使用 DSH 桌面端内置 CLI）：

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
```

安装完成后 **重启 DeepSeek Harness**（或重启 `dsh web`），进入左侧 **「插件」** 页面，打开 **`ZotWeave（Zotero 文献助手）`** 开关即可。

#### 方式 B：从本地仓库一键安装并自动启用所有 profile

```bash
git clone https://github.com/SuooL/zotweave.git
cd zotweave
node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless
```

脚本会自动调用 `dsh plugin add` 安装，并将 `"dsh-zotweave"` 写入对应 profile 的 `dsh.profile.bundles`（无需再手动拨动启用开关）。

#### 方式 C：完整手动 / 离线安装与配置

1. 下载 `dsh-zotweave-0.0.3.tgz`（或指向本地克隆路径 `packages/dsh-zotweave`）后离线安装：
   ```bash
   dsh plugin --profile desktop add /本地路径/dsh-zotweave-0.0.3.tgz
   ```
2. **手动启用插件（适用于 `headless` 或纯命令行配置）**：编辑 `~/.dsh/profiles/<profile>/package.json`，在 `dsh.profile.bundles` 数组末尾追加 `"dsh-zotweave"`：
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
3. *（可选）* **手动覆盖参数**：编辑 `~/.dsh/profiles/<profile>/cordis.patch.yml`（注意**不要**再套 `- insert:`，插件自带的 bundle patch 已完成挂载）：
   ```yaml
   - id: zotweave
     name: "dsh-zotweave"
     config:
       endpoint: "http://127.0.0.1:23121/mcp"
       mode: "readwrite" # 或 "readonly"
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
4. 重启 DeepSeek Harness。点开 **插件 → `ZotWeave（Zotero 文献助手）`** 即可使用内置的原生交互卡片：实时查看 Zotero 在线状态与会话调用统计、控制 Int8 语义索引、卡片内直接检索文献并复制 Key / BibTeX、在线修改配置即时热重载。

---

### 4.3 OpenAI Codex

#### 自动安装

```bash
node scripts/install.mjs --target codex
```

#### 手动安装

1. 复制 Skill 与零依赖桥接器：
   ```bash
   mkdir -p ~/.codex/skills/zotweave ~/.codex/zotweave-bridge
   cp -R plugins/codex/skills/zotweave/* ~/.codex/skills/zotweave/
   cp -R plugins/codex/bridge/* ~/.codex/zotweave-bridge/
   ```
2. 编辑 `~/.codex/config.toml` 添加 MCP 服务配置：
   - **Stdio 桥接模式（推荐，不受系统 `HTTP_PROXY` 代理影响）**：
     ```toml
     [mcp_servers.zotweave]
     command = "node"
     args = ["/Users/<你的用户名>/.codex/zotweave-bridge/zotweave-mcp-bridge.mjs"]
     startup_timeout_sec = 30

     [mcp_servers.zotweave.env]
     ZOTWEAVE_URL = "http://127.0.0.1:23121/mcp"
     ZOTWEAVE_MODE = "readwrite"
     ```
   - **Streamable HTTP 直连模式（无需 Node.js）**：
     ```toml
     [mcp_servers.zotweave]
     url = "http://127.0.0.1:23121/mcp"
     # 若 Zotero 开启了 Bearer Token 鉴权，取消下方注释：
     # http_headers = { Authorization = "Bearer <你的令牌>" }
     ```
3. 重启 Codex 即可使用全部 `zotweave_*` 工具。

---

### 4.4 Claude Code 与 Claude Desktop

#### 自动安装（Claude Code）

```bash
node scripts/install.mjs --target claude
```

#### 手动安装 — Claude Code CLI

1. 复制 ZotWeave Skill（推荐，让 Claude 遵循「先检索再分页读 PDF、保留批注原文」策略）：
   ```bash
   mkdir -p ~/.claude/skills/zotweave
   cp -R plugins/claude/skills/zotweave/* ~/.claude/skills/zotweave/
   ```
2. 注册 MCP 服务（二选一）：
   - **Streamable HTTP 直连（最简，零额外文件）**：
     ```bash
     claude mcp add --scope user --transport http zotweave http://127.0.0.1:23121/mcp
     # 如开启了 Bearer Token：
     # claude mcp add --scope user --transport http zotweave http://127.0.0.1:23121/mcp --header "Authorization: Bearer <令牌>"
     ```
   - **Stdio 桥接模式（天然免疫系统代理劫持）**：
     ```bash
     mkdir -p ~/.claude/zotweave-bridge
     cp -R plugins/claude/bridge/* ~/.claude/zotweave-bridge/
     claude mcp add --scope user zotweave -e ZOTWEAVE_URL=http://127.0.0.1:23121/mcp -- node ~/.claude/zotweave-bridge/zotweave-mcp-bridge.mjs
     ```

#### 手动安装 — Claude Desktop

1. 将 `plugins/claude/bridge/` 复制到固定目录（例如 `~/.zotweave-bridge/`）。
2. 编辑 Claude Desktop 配置文件：
   - **macOS**：`~/Library/Application Support/Claude/claude_desktop_config.json`
   - **Windows**：`%APPDATA%\Claude\claude_desktop_config.json`
   - **Linux**：`~/.config/Claude/claude_desktop_config.json`
3. 在 `"mcpServers"` 中加入：
   ```json
   {
     "mcpServers": {
       "zotweave": {
         "command": "/opt/homebrew/bin/node",
         "args": ["/Users/<你的用户名>/.zotweave-bridge/zotweave-mcp-bridge.mjs"],
         "env": {
           "ZOTWEAVE_URL": "http://127.0.0.1:23121/mcp",
           "ZOTWEAVE_MODE": "readwrite"
         }
       }
     }
   }
   ```
   *（Windows/Linux 请将 `"command"` 改为 `"node"` 或实际 Node 路径）*，保存后重启 Claude Desktop。

---

### 4.5 Cursor、Windsurf、Cherry Studio 等通用 MCP 客户端

ZotWeave 完整兼容标准 **MCP Streamable HTTP（`2025-03-26`）**，同时也提供通用零依赖 **Stdio 桥接器**：

- **Streamable HTTP 地址**：`http://127.0.0.1:23121/mcp`
- **通用 Stdio 命令配置**（适用于仅支持 Stdio MCP 的客户端）：
  ```json
  {
    "command": "node",
    "args": ["/绝对路径/zotweave/packages/mcp-bridge/bin/zotweave-mcp-bridge.mjs"],
    "env": {
      "ZOTWEAVE_URL": "http://127.0.0.1:23121/mcp",
      "ZOTWEAVE_MODE": "readwrite"
    }
  }
  ```

---

### 4.6 局域网 / 跨机远程对接配置

假设 Zotero 运行在台式机/工作站（如 `192.168.1.50`），AI Agent 运行在笔记本上：

1. 在运行 Zotero 的机器上，打开 **Zotero 设置 → ZotWeave → 服务器与远程**：
   - 勾选 **允许远程访问（`0.0.0.0`）**；
   - 生成或填入强 **Bearer Token**（非本机流量默认强制鉴权）；
   - 在操作系统防火墙中对内网/VPN 放行 TCP `23121` 端口。
2. 在客户端机器上配置：
   - `ZOTWEAVE_URL=http://192.168.1.50:23121/mcp`
   - `ZOTWEAVE_TOKEN=<你的令牌>`
   - 或直接运行安装脚本：`node scripts/install.mjs --target antigravity,dsh,codex --url http://192.168.1.50:23121/mcp --token <你的令牌>`

---

## 5. 第 4 步：日常科研工作流与 Prompt 示例

完成对接后，直接用自然语言向你的 AI Agent 提问即可：

- **跨语言概念检索 + 混合召回**：
  > 「用混合语义检索查一下我 Zotero 库里 2023 年之后关于多模态病理基础模型的文献，总结前 5 篇的核心方法与数据集。」
- **按页精读 + 优先查看个人划线批注（不爆上下文）**：
  > 「查看文献 `ABCD1234` 的元数据和我之前的 PDF 高亮批注，然后读取主论文 PDF 第 4 到 6 页的消融实验结果。」
- **区分正文与补充材料（Supplementary PDF）**：
  > 「列出文献 `ABCD1234` 的全部 PDF 附件，读取补充材料第 1–3 页提取训练超参数。」
- **带精准引文的综述写作**：
  > 「在我的『Spatial Transcriptomics』合集中找出评估细胞分割的 3 篇论文，做对比表格，并导出这 3 篇的 BibTeX 引文。」
- **一键导入文献并沉淀结构化笔记**：
  > 「把 DOI `10.1038/s41586-024-07441-w` 导入到『Foundation Models』合集，打上 `to-read` 和 `nature-2024` 标签，并生成一份结构化 Markdown 阅读笔记写入 Zotero。」

---

## 6. 验证体检、升级、卸载与常见问题排错

### 一键体检与端到端测试

```bash
npm run doctor
npm test
npm run test:live   # 需本地运行 Zotero 且已启用 ZotWeave 插件
```

### 升级方式

- **Zotero 插件**：下载新版 `zotweave-*.xpi`，在 **工具 → 插件 → 从文件安装插件...** 直接覆盖安装（原有配置与本地 Int8 向量索引均完整保留）。
- **Antigravity**：重跑 `node scripts/install.mjs --target antigravity`（或用新版 ZIP 覆盖解压 `~/.gemini/config/plugins/zotweave/`）。
- **DeepSeek Harness**：
  ```bash
  dsh plugin --profile desktop remove dsh-zotweave
  dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  ```
  *（本地仓库用户拉取最新代码后重跑 `node scripts/install.mjs --target dsh` 即可。）*

### 卸载方式

```bash
node scripts/install.mjs --target antigravity --uninstall
node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless --uninstall
node scripts/install.mjs --target codex --uninstall
node scripts/install.mjs --target claude --uninstall
```

Zotero 端在 **工具 → 插件 → ZotWeave → 移除** 即可卸载。

### 常见问题排错（FAQ）

| 问题现象 | 原因与解决方法 |
| :--- | :--- |
| macOS 下 Antigravity / Claude Desktop 报错 `spawn node ENOENT` | macOS 图形化应用不会继承终端 Homebrew 的 `PATH`。请把配置中的 `"command"` 改为 `"/opt/homebrew/bin/node"`（Apple Silicon）或 `"/usr/local/bin/node"`（Intel），或改用 `node scripts/install.mjs` 自动写入绝对路径。 |
| 提示 `Zotero is offline` / `ECONNREFUSED 127.0.0.1:23121` | 确认 Zotero 桌面端已启动且 **设置 → ZotWeave** 显示 `127.0.0.1:23121`，并用 `curl --noproxy '*' http://127.0.0.1:23121/health` 验证。 |
| 返回 `HTTP 401` 或 `HTTP 403` | `401`：Zotero 端设置了 Bearer Token，请在客户端同步配置 `ZOTWEAVE_TOKEN` / `token`；`403`：非本机 Host/Origin 被拦截，跨机访问请在 Zotero 开启「允许远程访问」。 |
| DeepSeek Harness 插件页看不到 ZotWeave | 需通过 `dsh plugin --profile desktop add ...` 正式安装（不能只拷到 `node_modules`），安装后**重启 DeepSeek Harness**，并确认 `~/.dsh/profiles/desktop/package.json` 的 `dependencies` 与 `dsh.profile.bundles` 均包含 `"dsh-zotweave"`。 |
| 语义 API 测试连接失败（报错端口 `11434`） | `11434` 是 Ollama 默认端口；若使用自带的本地 Apple MPS/CUDA 服务（`scripts/local-embed-server.py`），请在设置页点击 **`Local MPS (bge-m3)`** 快捷预设（端口为 **`11435`**）。 |
| 开启系统代理/VPN 后手动 `curl` 失败 | ZotWeave 的 Node 桥接器使用 `node:http` 直连回环地址，已天然免疫 `HTTP_PROXY`；手动用 `curl` 排查时加上 `--noproxy '*'` 即可。 |
