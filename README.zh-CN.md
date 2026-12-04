# ZotWeave

<p align="center">
  <img src="./shared/assets/logo.svg" alt="ZotWeave Logo" width="96" height="96" />
</p>

<p align="center">
  <strong>将本地 Zotero 文献库无缝织入每一个 AI Agent。</strong><br />
  <a href="./README.md">English</a> | 简体中文
</p>

**ZotWeave** 是一套 100% 开源、完全自包含的全栈套件，无需任何外部云端依赖，即可将你的本地 **Zotero 7–10** 文献库直接接入 **Antigravity**、**DeepSeek Harness (`dsh`)**、**OpenAI Codex** 与 **Claude Code / Desktop**。

---

## 核心特性

1. **统一 Zotero 7–10 插件（`zotero-plugin/`）**
   - 轻量级 `.xpi` 在 Zotero 内部托管标准 **MCP Streamable HTTP（`2025-03-26`）** 服务（默认监听 `127.0.0.1:23121`，可选开启 `0.0.0.0` 远程访问并强制校验 Bearer Token）。
   - 内置 **23 个高内聚工具**：元数据与原生 **FTS5** 全文检索、**本地 Int8 量化语义搜索**、按页码/游标分页读取 PDF、PDF 高亮与批注提取、零依赖原生 BibTeX/CSL 引文导出（安装 Better BibTeX 时自动增强 citekey）以及安全写入。
   - **中英双语 5 标签设置面板**：服务器与远程访问、5 档内容/Token 预算预设、语义与 Embedding API、索引与用量统计、四端实时配置一键复制。

2. **本地 Int8 语义检索与混合 RRF 引擎**
   - **通用 Embedding 接口**：支持自带的零下载本地 Apple MPS / CUDA 向量服务（`scripts/local-embed-server.py`，默认端口 `11435`）、Ollama（`/v1` 或 `/api`）、内网 vLLM/Xinference、SiliconFlow、OpenAI 等任意 OpenAI 兼容端点。
   - **超紧凑本地非云盘索引库**：采用 4 倍压缩的纯二进制 **Int8 量化向量**，默认存放在本地 Zotero Profile 目录，彻底避开 OneDrive / iCloud 同步锁库与体积膨胀。
   - **学术论文感知的索引管道**：
     - **笔记与批注优先**：书目元数据 → 子笔记 → PDF 高亮/批注排在正文之前，长论文绝不截断个人笔记与划线重点；
     - **参考文献智能剥离**：自动剔除中英文末尾 `References` / `参考文献` 噪音，同时保留 Nature/Science/ML 论文中位于参考文献之后的 `Methods` / `Appendix`；
     - **多 PDF 正文/补充材料感知与去重**：精准区分主论文与主流期刊补充材料（Nature `MOESM`/`_ESM`、Science `_sm`、Cell/Elsevier `mmc`、JAMA `supp`、JCO `DS_`、`-si`、中文 `补充材料/附录`），基于文本指纹自动跳过重复 PDF 副本，并为补充材料预留 ~25% 双向弹性块配额（默认 `1200` 字符 / `150` 重叠 / 单篇 `50` 块）。
   - **混合召回 + 后台自动同步**：语义向量与 Zotero 原生 FTS5 全文通过 RRF 融合；文献、笔记、PDF 高亮变更后 3 秒防抖自动增量更新。

3. **四端 AI 客户端原生适配 & ZotWeave Live 前端界面（`plugins/` & `packages/`）**
   - **Antigravity（`plugins/antigravity/` + `packages/live-ui/`）**：原生插件包，内含 MCP 桥接器、`SKILL.md`、`rules/AGENTS.md` 以及内置的 **ZotWeave Live** MCP App 交互面板（左侧全局边栏一级入口 + 会话右侧边栏）：
     - **项目/会话文献统计与实时调用流**：自动追踪每次检索、精读、引文导出与写笔记记录，按文献去重展示并支持自定义项目与 Zotero 合集绑定。
     - **Zotero 交互检索台与详情抽屉**：零对话 Token 直接切换 混合 RRF / 语义 / FTS5 / 元数据 检索，预览摘要、主/副 PDF 标记、原文高亮批注与 BibTeX，支持一键 **在 Zotero 中打开**、**附加到对话**、**让 Agent 精读**。
     - **索引与健康监控**：实时展示 Zotero `/health` 与本地 Int8 索引进度、体积、Token 用量，支持直接点击增量构建 / 重试失败 / 暂停 / 继续。
   - **DeepSeek Harness (`dsh`)**（`packages/dsh-zotweave/`）：官方标准 DSH 插件包（支持 `dsh plugin add` 原生安装与插件页管理），内置图标、中英双语元数据、23 个零子进程 `@deepseek-ai/dsh-tools` 原生工具，以及 **DSH 原生设置与检索卡片**（`desktop` / `web` 下实时展示 Zotero 状态、本会话调用统计、语义索引操作、快速文献检索与一键复制 BibTeX，配置热重载无需重启），同时兼容 `headless` / `tui`。
   - **OpenAI Codex**（`plugins/codex/`）：原生 Codex 插件包与 `~/.codex/config.toml` 自动配置脚本。
   - **Claude Code & Claude Desktop**（`plugins/claude/`）：原生 Claude 插件包与本地 Stdio 桥接器。

---

## 架构总览

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Zotero 7 / 8 / 9 / 10 Desktop  （单一数据源）                            │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  ZotWeave XPI 插件  (zotweave@suool.dev)                          │  │
│  │  Mozilla HttpServer · 127.0.0.1:23121（可选 0.0.0.0 + Token）      │  │
│  │  POST /mcp (Streamable HTTP 2025-03-26) · GET /health             │  │
│  │  23 个工具：浏览 · FTS5 · Int8 语义 · PDF 分页 · 引文 · 安全写入     │  │
│  └──────────────────────────────┬────────────────────────────────────┘  │
└─────────────────────────────────┼───────────────────────────────────────┘
                                  │ 回环 / 内网 HTTP（Host / Origin / Token 鉴权）
         ┌────────────────────────┼────────────────────────┐
         ▼                        ▼                        ▼
┌────────────────┐     ┌─────────────────────┐     ┌───────────────────────┐
│  dsh-zotweave  │     │  packages/core +    │     │  直连 Streamable HTTP │
│  原生 Cordis   │     │  mcp-bridge (Stdio) │     │  （可选）              │
│  插件          │     └──────────┬──────────┘     └───────────┬───────────┘
└───────┬────────┘                │                            │
        ▼                         ▼                            ▼
  DeepSeek Harness       Antigravity · Codex          Antigravity · Claude Code
  (desktop/web/headless) Claude Code · Desktop        Cursor · Cherry Studio
```

---

## 工具清单（23 个工具）

| 模块 | 工具名 | 核心能力 |
| :--- | :--- | :--- |
| **文献浏览** | `zotweave_list_libraries`, `zotweave_list_collections`, `zotweave_get_collection_items`, `zotweave_list_tags` | 个人库与群组库、递归合集树、标签计数 |
| **快速检索** | `zotweave_search`, `zotweave_search_fulltext`, `zotweave_search_annotations` | 加权元数据检索 + Zotero 原生 **FTS5** 全文片段检索 + PDF 批注检索 |
| **语义与索引** | `zotweave_semantic_search`, `zotweave_find_similar`, `zotweave_semantic_status`, `zotweave_manage_index` | 通用 Embedding URL、本地 **Int8 量化**非云盘 SQLite 索引、笔记/高亮优先、参考文献剥离、多 PDF 正文与补充材料弹性配额、**混合 RRF** 召回 |
| **深度阅读** | `zotweave_get_item`, `zotweave_read_content`, `zotweave_get_annotations` | **页码范围（`pageStart`/`pageEnd`）与游标分页（`offset`/`maxChars`）** 读 PDF/笔记（默认优先主论文 PDF，支持按 `attachmentKey` 直读补充材料）+ 5 档内容预设 |
| **引文导出** | `zotweave_export_citation`, `zotweave_list_citation_styles` | 零依赖原生 BibTeX / BibLaTeX / CSL-JSON / CSL 格式化，安装 **Better BibTeX** 后自动增强 |
| **安全写入** | `zotweave_add_by_identifier`, `zotweave_create_item`, `zotweave_update_item`, `zotweave_manage_tags`, `zotweave_upsert_note`, `zotweave_manage_collection`, `zotweave_trash_items` | 官方 DOI/arXiv/PMID/ISBN 抓取与去重、Markdown→Zotero HTML 笔记、变更前后 diff、可恢复回收站（默认关闭） |

---

## 快速开始

### 第 1 步：安装 Zotero 插件（`.xpi`）

从 [GitHub Releases](https://github.com/SuooL/zotweave/releases) 直接下载 `zotweave-0.0.2.xpi`，或从源码构建：

```bash
cd zotero-plugin && npm ci && cd ..
cd packages/live-ui && npm ci && cd ../..
npm run build
```

构建产物位于 `zotero-plugin/dist/zotweave-0.0.2.xpi`（以及 `zotweave.xpi`）：

1. 打开 **Zotero 7 / 8 / 9 / 10**。
2. 进入 **工具 → 插件**，点击右上角齿轮 → **从文件安装插件...**，选择 `zotweave-0.0.2.xpi`（或 `zotweave.xpi`）。
3. 打开 **Zotero 设置 → ZotWeave**，确认顶部状态胶囊显示 **`127.0.0.1:23121`**。

> **从其他 Zotero MCP 插件迁移？**  
> ZotWeave 默认使用 `23121` 端口，可与旧插件（如 `23120`）并行验证，确认无误后再卸载旧插件。

### 第 2 步：（可选）启动本地 Apple MPS / CUDA 向量服务

如果你希望零云端费用、免装 Ollama 直接运行中英跨语言语义检索（`BAAI/bge-m3`）：

```bash
# 前台直接启动（默认监听 11435，空闲 600 秒自动卸载模型释放显存/内存）
npm run embed:server

# macOS 一键安装为 launchd 开机自启服务
npm run embed:service:install
npm run embed:service:status
```

随后在 **Zotero 设置 → ZotWeave → 语义与 API** 中点击 **`Local MPS (bge-m3)`** 快捷标签（`http://127.0.0.1:11435/v1`），点「测试连接」，再到「索引与统计」点击「构建增量索引」。

### 第 3 步：安装并对接 AI 客户端插件

在 Zotero 端 `.xpi` 正常运行于 `127.0.0.1:23121` 后，即可安装对应 AI 客户端插件完成对接。仓库中 `plugins/` 已预构建包含 **ZotWeave Live** 界面与零依赖桥接器，**客户端对接无需执行 `npm install` 或重新构建**。

#### Antigravity（推荐：原生插件 + ZotWeave Live 交互界面）

- **方式 A — 一行命令自动安装（推荐，macOS 下自动写入 `node` 绝对路径）：**
  ```bash
  git clone https://github.com/SuooL/zotweave.git
  cd zotweave
  node scripts/install.mjs --target antigravity
  ```
- **方式 B — 直接下载 Release 压缩包（免 `git clone`）：**
  1. 从 [GitHub Releases](https://github.com/SuooL/zotweave/releases) 下载 `zotweave-antigravity-0.0.2.zip`。
  2. 解压到 `~/.gemini/config/plugins/zotweave/`（请确保 `node` 在系统 PATH 中；Apple Silicon macOS 若 GUI 找不到 `node`，可将 `mcp_config.json` 中的 `"command"` 改为 `/opt/homebrew/bin/node`）。

安装后 Antigravity 会自动发现并热加载插件，无需重启：
- **左侧全局边栏**：点击 **`ZotWeave Live`** 一级入口打开全页文献看板、Zotero 实时检索台与索引监控。
- **当前会话右侧边栏**：点右侧 `+` 菜单选择 **`ZotWeave Live`**，即可实时查看本项目触达文献，并使用 **「附加到对话」** / **「让 Agent 精读」**。
- **插件管理与卸载**：在 **Customizations → Plugins → Installed → `ZotWeave`** 中可随时启停或查看详情；重跑 `node scripts/install.mjs --target antigravity` 即升级，加 `--uninstall` 即卸载。

#### DeepSeek Harness (`dsh`)（推荐：官方原生插件包 + 内置状态/检索卡片）

- **方式 A — 从 GitHub Release 一行命令安装（免 `git clone`）：**
  ```bash
  # 按需安装到 desktop / web / headless 对应 profile
  dsh plugin --profile desktop add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  dsh plugin --profile web add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  dsh plugin --profile headless add https://github.com/SuooL/zotweave/releases/latest/download/dsh-zotweave.tgz
  ```
  安装后重启 DeepSeek Harness，在左侧 **「插件」** 页面找到 **`ZotWeave（Zotero 文献助手）`** 打开开关即可；点开详情页即可使用原生实时状态看板、语义索引按钮、快速 Zotero 检索（复制 Key / BibTeX）与热重载参数配置。

- **方式 B — 从本地仓库一键安装并自动启用（自动识别已有 profile）：**
  ```bash
  node scripts/install.mjs --target dsh --dsh-profile desktop,web,headless
  ```

#### OpenAI Codex 与 Claude Code

```bash
# OpenAI Codex（Skill + ~/.codex/config.toml）
node scripts/install.mjs --target codex

# Claude Code（Skill + claude mcp add）
node scripts/install.mjs --target claude

# 或一次性安装全部 4 端
node scripts/install.mjs --target all --dsh-profile desktop,web,headless

# 自定义端口、Bearer Token 或只读模式
node scripts/install.mjs --target antigravity,dsh,codex --url http://127.0.0.1:23121/mcp --mode readwrite
```

### 第 4 步：一键体检与测试

```bash
npm run doctor
npm test
npm run test:live   # 需本地运行 Zotero 且已安装 ZotWeave .xpi
```

---

## 安全与防误操作设计

- **默认仅监听回环地址**：Mozilla `HttpServer` 默认只绑定 `127.0.0.1`，拒绝非本机 `Host` 与跨站 `Origin`（返回 `403 Forbidden`，防止 DNS Rebinding）。
- **可选远程访问 + Bearer Token 强鉴权**：开启 `0.0.0.0` 远程监听时，默认强制非本机流量携带 Bearer Token（未鉴权返回 `401 Unauthorized`）。
- **双层写操作保护**：
  - `mode = "readonly"` 在 Zotero 端与客户端适配器同时拦截一切写/删操作；
  - `allowTrash` **默认关闭**；即便手动开启，`zotweave_trash_items` 也只移入 Zotero 可恢复回收站，绝不执行永久硬删除。
- **天然免疫系统代理劫持**：`packages/core` 使用 Node 原生 `node:http` 直连回环地址，不受 `HTTP_PROXY` / `HTTPS_PROXY` 环境变量干扰。

---

## 开发规范与发版流程

本仓库严格执行 **`feature/*` → 本地全套 CI → PR（Squash Auto-Merge）→ `dev` → Release PR → `main` → `vX.Y.Z` Tag** 流程。`dev` 与 `main` 均已开启 GitHub 硬保护（`enforce_admins: true`），禁止任何直接提交或推送，所有正式版本仅在 `main` 上打 Tag 自动发布。

- 贡献者与分支提交规范：[CONTRIBUTING.md](./CONTRIBUTING.md)
- 仓库级 AI Agent 工程守则：[AGENTS.md](./AGENTS.md)
- 完整分支拓扑、门禁矩阵与发布流水线：[docs/development-workflow.md](./docs/development-workflow.md)

---

## 开源协议

MIT © SuooL & Contributors
