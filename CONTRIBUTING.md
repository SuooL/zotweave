# Contributing to ZotWeave / 开发与协作规范

感谢你参与 **ZotWeave** 的开发！本仓库采用 **统一 Zotero 端 `.xpi` + 多 AI 客户端原生适配** 的单仓全栈结构，所有贡献均须遵循本规范及 [docs/development-workflow.md](./docs/development-workflow.md) 中的完整流程。

---

## 1. 分支模型（`main` / `dev` / `feature`）

本仓库采用清晰的三层分支流，**严禁直接向 `main` 强推或提交未经验证的代码**：

| 分支 | 定位 | 来源分支 | 合并目标 | 保护与要求 |
| :--- | :--- | :--- | :--- | :--- |
| **`main`** | 稳定发布主干（随时可打 tag 发布 `.xpi`） | — | — | 受保护分支；只接受来自 `dev`（常规发版）或 `hotfix/*` 的 PR；CI 必须全绿 |
| **`dev`** | 日常开发集成分支（默认 PR 目标） | `main` | `main` | 受保护分支；所有功能/修复先汇聚到此并保持 CI 全绿 |
| **`feat/<scope>-<slug>`** | 新功能开发分支 | `dev` | `dev` | 单一主题、小步提交、Squash Merge 入 `dev` |
| **`fix/<scope>-<slug>`** | 缺陷修复分支 | `dev` | `dev` | 附带复现与回归测试、Squash Merge 入 `dev` |
| **`refactor/<scope>-<slug>`** | 重构分支 | `dev` | `dev` | 不改变对外 MCP 协议契约 |
| **`docs/<slug>`** / **`chore/<slug>`** | 文档、CI、依赖维护 | `dev` | `dev` | 保持轻量化 |
| **`hotfix/<slug>`** | 紧急线上修复（仅生产阻断 Bug） | `main` | `main` **且同步回** `dev` | 合并 `main` 后立即打补丁 tag 并回并 `dev` |

### 常用 `<scope>` 约定
- `zotero` — `zotero-plugin/`（Zotero 7–10 `.xpi` 插件、HTTP/MCP 服务、19 工具、设置面板）
- `core` — `packages/core/`（共享零依赖 HTTP 客户端）
- `bridge` — `packages/mcp-bridge/`（Stdio ↔ Streamable HTTP 桥接器）
- `antigravity` — `plugins/antigravity/`（Antigravity 原生插件）
- `dsh` — `packages/dsh-zotweave/`（DeepSeek Harness 原生 Cordis 插件）
- `codex` — `plugins/codex/`（OpenAI Codex 插件与配置）
- `claude` — `plugins/claude/`（Claude Code / Desktop 插件）
- `shared` — `shared/`（统一 `SKILL.md`、`AGENTS.md`、Logo 图标）
- `scripts` / `ci` / `docs` — 安装器、`doctor`、GitHub Actions 与文档

---

## 2. 标准开发流程（Step-by-Step）

```bash
# 1. 确保本地 dev 最新
git checkout dev
git pull --ff-only origin dev

# 2. 从 dev 切出特性分支
git checkout -b feat/zotero-semantic-filter

# 3. 开发、构建与同步单一信源
npm run build        # 打包 zotero-plugin/dist/zotweave.xpi 并同步 shared/ 到四端
npm test             # 运行单元测试、Stdio 桥接测试、DSH 包校验
npm run verify:sync  # 确认各客户端插件包与 shared/ 零漂移

# 4. 如涉及 Zotero 运行时改动，务必执行真机端到端验证
npm run doctor
npm run test:live

# 5. 提交并推送特性分支，提 PR 到 dev
git push -u origin feat/zotero-semantic-filter
gh pr create --base dev --fill
```

---

## 3. 提交信息规范（Conventional Commits）

采用 `<type>(<scope>): <imperative summary>` 格式：

- `feat`：新功能或新工具
- `fix`：Bug 修复
- `refactor`：内部重构（无行为变更）
- `perf`：检索/读取性能优化
- `test`：补充或修正测试
- `docs`：文档更新
- `chore` / `ci`：构建脚本、CI/CD、依赖更新

示例：
```text
feat(zotero): add page-level PDF slicing to zotweave_read_content

- Prefer Zotero .zotero-ft-cache form-feed page splits before PDFWorker
- Add unit tests for pageStart/pageEnd boundary clamping
```

> 若使用 AI 协作完成提交，请在提交正文空一行后附带 `Co-authored-by` trailer。

---

## 4. 核心工程守则（Hard Rules）

1. **单一信源零漂移（Single Source of Truth）**
   - 统一工作流、安全规则、图标与客户端核心必须只在 `shared/` 与 `packages/core/`、`packages/mcp-bridge/` 中修改，**禁止手改同步副本**；修改后必须运行 `npm run sync` 并一并提交（CI 会用 `npm run verify:sync` 强校验）。
2. **MCP 协议向后兼容**
   - `zotero-plugin` 的 `POST /mcp` 必须严格遵守 Streamable HTTP (`2025-03-26`) 规范：通知返回 `202 Accepted` 空体、`GET /mcp` 返回 `405`、`DELETE /mcp` 返回 `204`。
   - 已有工具名与必填参数不得做破坏性重命名；新增参数必须提供合理默认值。
3. **本地安全与写操作底线**
   - Zotero 端 HTTP 服务必须严格仅绑定回环地址（`127.0.0.1`），不得放宽 `Host` / `Origin` 防护。
   - **永不实现永久硬删除**；`zotweave_trash_items` 只能移入 Zotero 可恢复回收站且默认关闭。
   - 客户端层 `packages/core` 必须继续走 `node:http` 绕过系统代理环境变量。
4. **版本号同步**
   - 发版前统一同步 `package.json`、`zotero-plugin/manifest.json`、`zotero-plugin/package.json`、`packages/*/package.json`、`plugins/*/plugin.json`（及 `.claude-plugin` / `.codex-plugin`）中的版本号。

---

## 5. 发布流程（`dev` → `main` → GitHub Release）

详见 [docs/development-workflow.md](./docs/development-workflow.md#4-版本发布流程release-pipeline)。当在 `main` 上推送 `vX.Y.Z` tag 时，GitHub Actions（`.github/workflows/release.yml`）会自动构建 `zotweave-X.Y.Z.xpi`、生成 `SHA256SUMS.txt` 并发布到 GitHub Releases。
