## Summary / 变更摘要

<!-- 简述本 PR 解决的问题、改动动机与核心实现 -->

- Target branch: `dev` (or `main` for release / hotfix)
- Scope: `zotero` / `core` / `bridge` / `antigravity` / `dsh` / `codex` / `claude` / `shared` / `docs`

## Changes / 主要改动

- [ ] ...

## Verification Checklist / 验收清单

- [ ] `npm run build` succeeds and builds `zotero-plugin/dist/zotweave.xpi`
- [ ] `npm run verify:sync` passes (no drift between `shared/` and client plugins)
- [ ] `npm test` passes (unit, bridge, and dsh tests)
- [ ] If `zotero-plugin/` changed: verified live on Zotero 7–10 via `npm run doctor` & `npm run test:live`
- [ ] No breaking changes to existing MCP tool names/schemas, loopback security, or non-destructive trash guards
- [ ] Documentation (`README.md` / `SKILL.md` / `CONTRIBUTING.md`) updated if behavior changed
