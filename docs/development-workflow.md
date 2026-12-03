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
    merge dev id: "Release PR -> main" tag: "v0.0.1"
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

### 分支生命周期纪律与强制红线
- **禁止直接向 `dev` 或 `main` 提交/推送**：两条主干分支均开启 GitHub 硬保护（`enforce_admins: true` + 必须走 Pull Request + 必须通过 `build-and-test` CI），任何常规功能、修复、文档与发版准备均须先切特性分支再走 PR。
- **提交前必须本地跑通全套 CI**：推送特性分支前，必须在本地完成 `npm run build && npm run verify:sync && npm test`（改动 `zotero-plugin/` 时额外执行 `npm run doctor && npm run test:live`），确认全绿后再开 PR。
- **PR 统一开启 Auto-Merge 并自动删分支**：
  - `feat/*` / `fix/*` / `chore/*` → `dev`：`gh pr merge --auto --squash --delete-branch`
  - `dev` → `main`（发版）：`gh pr merge --auto --merge`（保留发版合并节点，不删 `dev`）
- **发版只在 `main` 上打 Tag**：禁止在 `dev` 或特性分支打发布 Tag；每次发布必须先通过 Release PR 合入 `main`，再在 `main` 上推送 `vX.Y.Z` 触发 `.github/workflows/release.yml`。
- 特性分支合并入 `dev` 后**立即删除**远程（GitHub 自动删除）与本地分支（`git branch -d <branch>`）。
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

## 4. 版本发布流程（Release Pipeline — 仅在 `main` 发版）

遵循 **Semantic Versioning (`MAJOR.MINOR.PATCH`)**，严禁在 `dev` 上打发布 Tag：

1. **从 `dev` 切出发版准备分支**：
   ```bash
   git checkout dev && git pull --ff-only origin dev
   git checkout -b chore/release-v0.0.1
   ```
2. **统一更新版本号并完成本地 CI 验证**：
   - 同步更新根 `package.json`、`zotero-plugin/manifest.json`、`zotero-plugin/package.json`、`zotero-plugin/package-lock.json`、`zotero-plugin/src/index.ts`、`zotero-plugin/content/preferences.xhtml`、`packages/*/package.json`、`packages/core/src/client.mjs`、`packages/mcp-bridge/bin/zotweave-mcp-bridge.mjs`、`packages/dsh-zotweave/lib/index.js`、`plugins/antigravity/plugin.json`、`plugins/claude/.claude-plugin/plugin.json`、`plugins/codex/.codex-plugin/plugin.json`、`scripts/local-embed-server.py`；
   - 执行本地完整 CI 门禁：`npm run build && npm run verify:sync && npm test && npm run doctor && npm run test:live`。
3. **PR 合入 `dev`（Squash Auto-Merge），再发 `dev` → `main` Release PR（Merge Commit Auto-Merge）**：
   - `chore/release-vX.Y.Z` → `dev`：开启 Squash Auto-Merge，待 `build-and-test` 绿灯自动合入并删分支；
   - `dev` → `main`：创建 Release PR，开启 Merge Commit Auto-Merge，待 `build-and-test` 绿灯自动合入 `main`。
4. **在 `main` 上打 Annotated Tag 触发自动发布**：
   ```bash
   git checkout main && git pull --ff-only origin main
   git tag -a v0.0.1 -m "Release v0.0.1"
   git push origin v0.0.1
   ```
   GitHub Actions（`.github/workflows/release.yml`）会自动：
   - 构建 `zotweave-0.0.1.xpi`；
   - 运行完整测试集与 `verify:sync`；
   - 生成 `update.json` 与 `SHA256SUMS.txt`；
   - 创建 GitHub Release 并自动上传 `.xpi`、`update.json` 与校验文件。

---

## 5. GitHub 仓库保护与 Auto-Merge 标准配置

为强制落地「**不允许直推 `dev`/`main`，必须走 PR + CI + Auto-Merge**」，仓库标准保护配置如下（单人维护场景下 `required_approving_review_count=0` 既可彻底阻断直推，又不卡自审 Auto-Merge）：

```bash
# 1. 开启仓库级 Auto-Merge 与合入后自动删分支
gh api -X PATCH repos/SuooL/zotweave \
  -F allow_auto_merge=true \
  -F delete_branch_on_merge=true

# 2. 对 dev 和 main 同时启用强保护（含管理员 enforce_admins=true）
for BRANCH in dev main; do
  gh api -X PUT "repos/SuooL/zotweave/branches/${BRANCH}/protection" \
    -H "Accept: application/vnd.github+json" \
    --input - <<'EOF'
{
  "required_status_checks": { "strict": true, "contexts": ["build-and-test"] },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null
}
EOF
done
```
