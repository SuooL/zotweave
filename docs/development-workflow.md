# ZotWeave 完整开发与发布工作流规范

本文档定义 ZotWeave 的全生命周期工程流程：分支拓扑、开发节奏、代码审查门禁、多端同步校验、自动化 CI 与版本发布，以及 GitHub 仓库保护建议配置。

---

## 1. 分支拓扑图（`main` / `dev` / `feature` / `hotfix`）

```mermaid
gitGraph
    commit id: "c1e5648 init"
    branch dev
    checkout dev
    commit id: "docs: workflow & CI"
    branch feat/zotero-fts-ranking
    checkout feat/zotero-fts-ranking
    commit id: "feat(zotero): tune FTS5 snippet rank"
    commit id: "test(zotero): add ranking cases"
    checkout dev
    merge feat/zotero-fts-ranking id: "PR #1 squash -> dev"
    branch feat/dsh-tool-groups
    checkout feat/dsh-tool-groups
    commit id: "feat(dsh): add group toggle"
    checkout dev
    merge feat/dsh-tool-groups id: "PR #2 squash -> dev"
    checkout main
    merge dev id: "Release PR -> main" tag: "v0.1.0"
    branch hotfix/zotero-port-lock
    checkout hotfix/zotero-port-lock
    commit id: "fix(zotero): release socket on reload"
    checkout main
    merge hotfix/zotero-port-lock id: "Hotfix PR -> main" tag: "v0.1.1"
    checkout dev
    merge hotfix/zotero-port-lock id: "Sync hotfix -> dev"
```

---

## 2. 分支职责与合并策略

| 合并方向 | 推荐合并方式 | 原因 |
| :--- | :--- | :--- |
| `feat/*` / `fix/*` / `docs/*` → `dev` | **Squash and merge** | 保持 `dev` 提交历史线形、一条 PR 对应一条清晰语义 commit |
| `dev` → `main`（发版） | **Create a merge commit**（或 Fast-forward） | 保留清晰发版边界，方便回溯某次 Release 包含的全部 `dev` 提交 |
| `hotfix/*` → `main` & `dev` | **Merge commit / Cherry-pick** | 保证 `main` 与 `dev` 同步包含紧急修复，避免下次发版冲突 |

### 分支生命周期纪律
- 特性分支合并入 `dev` 后**立即删除**远程与本地分支（`git branch -d <branch>`）。
- 单个 PR 建议聚焦一个明确改动点（理想 diff < 500 行），跨模块大改动应拆为「1. Zotero 端协议/工具 PR → 2. 客户端适配 PR」。
- 任何分支落后 `dev` 时，优先 `git fetch origin && git rebase origin/dev` 保持历史干净，禁止把未验证的临时调试代码混入提交。

---

## 3. 质量门禁矩阵（合并前必须满足）

| 检查项 | 触发命令 | `feat/* → dev` | `dev → main` |
| :--- | :--- | :---: | :---: |
| 构建 `.xpi` 与多端资产同步 | `npm run build` | 必需（CI 自动跑） | 必需 |
| 单一信源零漂移检查 | `npm run verify:sync` | 必需（CI 自动跑） | 必需 |
| 单元 + 桥接 + DSH 自动化测试 | `npm test` | 必需（CI 自动跑） | 必需 |
| `zotweave.xpi` 压缩包结构完整 | CI 校验 `manifest.json`/`bootstrap.js`/`content/zotweave.js` | 必需（CI 自动跑） | 必需 |
| Zotero 实机端到端检查 | `npm run doctor && npm run test:live` | 改动 `zotero-plugin/` 时必需 | 必需 |
| 四端真机抽检（Antigravity / dsh / Codex） | `node scripts/install.mjs ...` + 实测 | 改动对应客户端时必需 | 必需 |

---

## 4. 版本发布流程（Release Pipeline）

遵循 **Semantic Versioning (`MAJOR.MINOR.PATCH`)**：

1. **在 `dev` 上准备发版分支**：
   ```bash
   git checkout dev && git pull --ff-only origin dev
   git checkout -b chore/release-v0.2.0
   ```
2. **统一更新版本号并构建检验**：
   - 同步更新根 `package.json`、`zotero-plugin/manifest.json`、`zotero-plugin/package.json`、`packages/*/package.json`、`plugins/antigravity/plugin.json`、`plugins/claude/.claude-plugin/plugin.json`、`plugins/codex/.codex-plugin/plugin.json`；
   - 执行 `npm run build && npm test && npm run verify:sync && npm run test:live`。
3. **合并 `chore/release-v0.2.0` → `dev`，再发起 `dev` → `main` Release PR**：
   - 等待 GitHub Actions `CI` 全部通过；
   - 将 `dev` 合并入 `main`。
4. **在 `main` 上打 Tag 触发自动发布**：
   ```bash
   git checkout main && git pull --ff-only origin main
   git tag -a v0.2.0 -m "Release v0.2.0"
   git push origin v0.2.0
   ```
   GitHub Actions（`.github/workflows/release.yml`）会自动：
   - 构建 `zotweave-0.2.0.xpi`；
   - 运行完整测试集；
   - 生成 `SHA256SUMS.txt`；
   - 创建 GitHub Release 并自动上传 `.xpi` 与校验文件。

---

## 5. GitHub 仓库初始化与分支保护建议命令

在你的本机终端首次创建公开仓库后，可按如下命令一次性推送 `main` 与 `dev`，并把默认分支或分支保护配置到位：

```bash
cd ~/git/zotweave

# 1. 创建公开仓库并推送 main
gh repo create SuooL/zotweave --public --source=. --remote=origin --push \
  --description "Weave your local Zotero library into Antigravity, DeepSeek Harness, OpenAI Codex, and Claude."

# 2. 推送 dev 分支
git push -u origin dev

# 3. 为仓库添加 Topics（提升开源检索曝光）
gh repo edit SuooL/zotweave \
  --add-topic zotero --add-topic mcp --add-topic antigravity \
  --add-topic deepseek --add-topic codex --add-topic claude --add-topic academic-research

# 4. 可选：为 main 和 dev 开启分支保护（要求 CI 通过后才允许合并）
gh api -X PUT repos/SuooL/zotweave/branches/main/protection \
  -H "Accept: application/vnd.github+json" \
  -f required_status_checks.strict=true \
  -f 'required_status_checks.contexts[]=build-and-test' \
  -F enforce_admins=false \
  -F required_pull_request_reviews=null \
  -F restrictions=null
```
