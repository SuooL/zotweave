# Changelog

All notable changes to **ZotWeave** are documented in this file.

## [0.0.3] — 2026-12-04

### Added
- **Official DeepSeek Harness (`dsh`) Bundle Plugin (`packages/dsh-zotweave/`)**:
  - Added full DSH `0.2.x` plugin metadata (`engines.dsh`, `icon.svg`, bilingual `locale/{en,zh}.json`, `README.md`, `exports`, `dsh.client`), volatile hot-reloading `Config`, and zero `peerDependencies` for clean offline `pnpm` installation.
  - Added `/api/dsh-zotweave/{status,search,index,export,clear-activity}` Fetch RPC routes (`lib/rpc.mjs`) and in-session usage telemetry (`lib/activity.mjs`).
  - Built native **DSH Settings & Search UI Card** (`src/client/` → `lib/client-ui.js`) mounted on `plugins.bundle.config` with live Zotero status, Int8 index controls, interactive quick search with one-click `itemKey`/BibTeX copy, live config toggles, and session activity feed.
- **Release Packaging**:
  - GitHub Releases now automatically publish `dsh-zotweave-X.Y.Z.tgz`, versionless `dsh-zotweave.tgz`, and versionless `zotweave-antigravity.zip` alongside `zotweave-X.Y.Z.xpi` / `zotweave.xpi`.
- **Comprehensive Open-Source Documentation**:
  - Added full bilingual installation, manual setup, LAN remote access, workflow examples, and troubleshooting guides in [docs/user-guide.md](./docs/user-guide.md) and [docs/user-guide.zh-CN.md](./docs/user-guide.zh-CN.md).
  - Added standalone manual setup READMEs for `plugins/antigravity`, `packages/dsh-zotweave`, `plugins/codex`, and `plugins/claude`.

### Changed
- Upgraded `scripts/install.mjs` and `scripts/doctor.mjs` to install and verify `dsh-zotweave` via official `dsh plugin --profile <name> add` + `dsh.profile.bundles` across `desktop`, `web`, and `headless` profiles (auto-migrating legacy manual copies and `- insert:` patch blocks).
- Updated Zotero Preferences DSH snippet to show official `dsh plugin add` and clean `- id: zotweave` config override.

## [0.0.2] — 2026-12-04

### Added
- **ZotWeave Live** interactive MCP App (`packages/live-ui/` + `--enable-ui` in `zotweave-mcp-bridge.mjs`) for Antigravity (`global` left-sidebar full page + `aux_pane` conversation side pane) with live project/session paper tracking, interactive Zotero search, paper inspector, **Open in Zotero**, **Attach to Chat**, **Ask Agent to Read**, and Int8 index controls.
- Pre-built Antigravity release archive (`zotweave-antigravity-0.0.2.zip`) and `plugins/antigravity/README.md`.

## [0.0.1] — 2026-12-03

### Added
- Initial full-stack release: unified Zotero 7–10 Streamable HTTP MCP plugin (`23` tools), local Int8 quantized SQLite semantic & Hybrid RRF engine with paper-aware chunking (notes/highlights priority, reference stripping, multi-PDF main vs. supplementary deduplication), local Apple MPS/CUDA embedding server + macOS LaunchAgent service, bilingual EN/ZH 5-tab Zotero Preferences UI, and multi-client adapters for Antigravity, DeepSeek Harness, OpenAI Codex, and Claude.
