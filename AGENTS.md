# ZotWeave Repository Engineering Rules (`AGENTS.md`)

All contributors and AI coding agents working in this repository **MUST** obey these workflow and safety rules without exception.

## 1. Strict Branching & PR Policy (NO Direct Commits to `dev` or `main`)

- **Never commit or push directly to `dev` or `main`.** Both branches are protected on GitHub (`enforce_admins: true`, PR required, `build-and-test` required status check).
- Every change **MUST** start from an up-to-date `dev` branch on a dedicated short-lived branch:
  - `feat/<scope>-<slug>` — new features
  - `fix/<scope>-<slug>` — bug fixes
  - `refactor/<scope>-<slug>` — internal refactors
  - `docs/<slug>` / `chore/<slug>` — docs, CI, release prep
  - `hotfix/<slug>` — emergency production fixes branched from `main` (PR to `main`, then sync back to `dev`)
- **Mandatory workflow order**:
  1. Branch from `dev` (`git checkout dev && git pull --ff-only origin dev && git checkout -b <type>/<scope>-<slug>`).
  2. Run **local CI checks** before pushing:
     ```bash
     npm run build
     npm run verify:sync
     npm test
     ```
     Plus when touching `zotero-plugin/`:
     ```bash
     npm run doctor
     npm run test:live
     ```
  3. Push the feature branch and open a PR targeting `dev` (include a `Co-authored-by` trailer in commit messages and PR body when assisted by AI).
  4. Enable **Squash Auto-Merge** (`gh pr merge --auto --squash --delete-branch`) so the PR merges automatically once GitHub Actions `build-and-test` passes and deletes the branch cleanly.

## 2. Releases Only on `main`

- Version releases happen **exclusively on `main`**:
  1. Prepare version bumps on `chore/release-vX.Y.Z` → PR → Squash Auto-Merge into `dev`.
  2. Open a Release PR `dev` → `main` (`Create a merge commit` + Auto-Merge after CI passes).
  3. Pull `main`, create an annotated tag `vX.Y.Z` on `main`, and push the tag (`git push origin vX.Y.Z`) to trigger `.github/workflows/release.yml`.
- Never tag releases on `dev` or feature branches.

## 3. Single Source of Truth & Safety

- Shared skills, rules, icons, and bridge code live only in `shared/`, `packages/core/`, and `packages/mcp-bridge/`. Run `npm run sync` and verify with `npm run verify:sync`.
- Keep Zotero MCP loopback-only by default (`127.0.0.1`), enforce Bearer token checks when remote access is enabled, and never implement permanent hard deletion.

Full details: [CONTRIBUTING.md](./CONTRIBUTING.md) and [docs/development-workflow.md](./docs/development-workflow.md).
