# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

A static, client-only chat web app (Chinese UI, `zh-CN`/`en-US`) built with Preact + Vite + TypeScript and pnpm. It talks directly from the browser to the DeepSeek Anthropic-compatible Messages API (`/anthropic/v1/...`) and speech tools (`/v1/tools/...`); there is no backend. All chat history lives in IndexedDB and user settings in localStorage. Built as a relative-base bundle (`base: './'`) so it works from `file://` as well as a static host.

## Commands

```bash
pnpm dev        # Vite dev server on port 8090
pnpm build      # tsc -b && vite build
pnpm preview    # Vite preview on port 8090
pnpm type       # tsc -b (type-check app + node configs)
pnpm lint       # oxlint src vite.config.ts
pnpm format     # oxfmt --write . (config: .oxfmtrc.json — no semicolons, single quotes, width 100)
```

There is no test suite or test script. Use `pnpm type` and `pnpm lint` for verification.

Build-time API origin: `vite.config.ts` exports `createConfig({ apiOrigin, server })`, injecting `__API_ORIGIN__` (default `https://api.deepseek.com`). A custom `apiOrigin` allows a dev proxy or alternative deployment; `src/services/api/client.ts` reads `__API_ORIGIN__` directly. The config also injects `<meta name="application-version">` from `package.json` and emits `LICENSE` into `dist/`.

## Enforced Conventions

Configured in `tsconfig.app.json` and `.oxlintrc.json` — these are errors, not suggestions:

- **Named exports only**: `import/no-default-export` is enabled; the only exception is `vite.config.ts` (suppressed inline). Components are `export const X = ...`.
- **No circular imports**: `import/no-cycle` is an error. Shared types/helpers must be extracted instead of importing back across layers.
- **Local imports use `.js` extensions** (`allowImportingTsExtensions` + bundler resolution), e.g. `import { x } from './foo.js'`.
- **`verbatimModuleSyntax`**: use `import type` for types. **`erasableSyntaxOnly`**: no enums, namespaces, or constructor parameter properties. `noUnusedLocals`/`noUnusedParameters` are on.
- Other strict lint rules: `no-console`, `no-explicit-any`, `no-non-null-assertion`, `curly: all`, `react/exhaustive-deps` (as error; `rules-of-hooks` is off).
- **Preact, not React**: hooks from `preact/hooks`, `memo` from `preact/compat`, `ComponentChildren` from `preact`, `jsxImportSource: preact`. (tsconfig paths map `react` → `preact/compat` for third-party deps.)
- Code comments are written in Chinese and explain design contracts; match that style. User-facing text belongs in `src/i18n/zh.ts` + `en.ts`.

## Architecture

### App shell and state

- `src/main.tsx` calls `ensureKatex()` and `setupTheme()` before rendering `App`.
- `src/app/App.tsx` composes layout: desktop `Sider` (collapsible) vs mobile drawer (`MobileSider` below the 768px `useIsMobile()` breakpoint in `app/viewport.ts`), `SessionView` / `Welcome`, `SearchPanel`, `SettingsDialog`, `Toast`. It calls `initChat()` and `ensureApiKey()` on mount and wires global effects (upload notices, persistence binding, closing UI state on session switch).
- State is Zustand (`create`). The main store is `useChatStore` in `services/chat/store.ts`; settings are in `services/settings.ts` (localStorage keys `chat-demo:*`); drafts and upload tasks live in `services/chat/drafts.ts` and `services/attachments.ts`. Small UI-only stores are colocated with components (`settingsDialogState.ts`, `searchPanelState.ts`, `mobileSiderState.ts`, `toastState.ts`).
- UI primitives in `components/base/` (Button, IconButton, Modal, Menu, Select, Toast, Tooltip); floating layers render on `body` with fixed positioning computed by `anchored.ts` (`useAnchoredPosition`).

### Chat data model and persistence

- `services/chat/types.ts`: `Session` holds all messages of all branches; user messages carry `files: FileAttachment[]`; assistant messages hold ordered `blocks` (thinking / text / raw server-tool blocks), `status`, `stopReason`, `usage`, `error`, and `prefix` (whether it may be used as a continuation prefix). Branches are represented by `parentId` / `selectedChildId`; legacy linear sessions (`rootMessageId === undefined`) are normalized by `services/chat/branches.ts`, which also provides `getVisibleMessages` (current branch path) and `appendBranch`/`selectVersion`.
- `services/chat/db.ts`: IndexedDB database `chat-demo` (version 11) with stores `sessions`, `sessionSummaries` (indexed by `fileIds` for reference-counted deletion), `files` (stored blobs keyed by attachment id), plus `sessionsStaging`/`filesStaging` used only during history import. No migration of old message formats.
- `store.ts` is the orchestrator for all session mutations (send, regenerate, edit, switch version, continue, retry upload, rename, delete, history replace). It keeps only summaries plus a small LRU of loaded session details in memory (`SESSION_CACHE_LIMIT = 5`) and persists through an rAF-batched flush when streaming. `replaceHistory` atomically swaps all IndexedDB data inside one transaction (used by import and clear-all).

### API and streaming pipeline

- `services/api/client.ts`: `request()` wraps fetch and maps failures to `ApiError` (`http`/`stream`/`network`/`interrupted`/`protocol`); `streamMessage()` is an async generator of typed SSE events (`sse.ts` parses the event stream per spec, `parseEvent.ts` validates the protocol). `errors.ts` classifies failures (401/402/413/429/5xx/network) without choosing UI copy; `describe.ts` and each component pick translated messages.
- Request building lives in `services/chat/reply.ts`: `applyEvent` folds stream events into the assistant message, `settleReply` finalizes status, and `toRequestMessages` converts visible history into Anthropic-format params. Only completed/stopped non-refusal rounds with text enter context; historical thinking and non-`read_link` tool blocks are dropped; `read_link` call+result pairs (with signature) are resent; server template text (`isTemplate`), refusal content, and client tool calls are excluded; `prefix` controls continuation prefill. `latest_reminder` snapshots are inserted when they change (`latestReminder.ts`).
- `streamReply` in `store.ts` is the end-to-end flow: ensure uploads (`prepareFiles`, `ensureServerId`, image size recheck), call `streamMessage`, throttle UI updates via `requestAnimationFrame`, abort on stop, persist on completion, and retry up to `FILE_RETRY_LIMIT` times with exponential backoff if the server rejects a `file_id` (clearing and re-uploading the affected attachments). Auto-title requests are cancelled when the user renames.

### Attachments

`services/attachments.ts` handles the whole lifecycle: extension whitelist (`uploadExts.ts`), per-purpose size limits (64 MB general / 32 MB `user_data`), max 50 files, a 3-concurrent upload queue, and `useUploads` tasks keyed by the attachment's local id. Upload purpose is `null` for images (resized via `utils/resizeUploadImage.ts`), `rich_layout_recognition` for pdf/doc/ppt, `user_data` otherwise. Attachments without a `serverId` are uploaded lazily before sending (blobs read from IndexedDB); imported attachments with no local original stay display-only. Quota failures emit a toast notice via `onUploadNotice`.

### Markdown and rich content

Pipeline in `components/markdown/Markdown.tsx`: streaming throttle (`useThrottleMarkdownRender`, based on render time) → `toMdAst` (`services/markdown/parse.ts`, micromark GFM + `micromark-extension-llm-math` with single-dollar math, citation `[citation:N]` replacement with source nodes, indented code disabled) → `MarkdownAstRenderer.tsx`. Code highlighting is Prism with lazy per-language chunks (`services/markdown/highlight.ts`); KaTeX (`katex.ts`) and mermaid (`mermaid.ts`, renders serialized through a queue) are dynamically imported. `services/chat/view.ts` is a pure derivation from raw reply blocks to UI steps (thinking/search/open/find/read_link timeline, final answer markdown, numbered `Source` registry). Streaming state is pushed via `scrollContext`.

### History import/export

`services/chat/history/` implements the `deepseek_data-*.zip` format version 3 (export/import of full message trees and images, with validation and atomic replace). `backup.ts` serializes export/import/clear-all in a queue. The detailed rules — archive layout, validation, conversion between archive and local messages, what survives round-trips, ZIP constraints — are documented in `src/services/chat/history/README.md` and file comments; read it before touching that module.

### i18n, theme, UI

- `src/i18n/index.ts`: `TranslationKey` is derived from `zh.ts`; `en.ts` must satisfy `Record<TranslationKey, string>`. Components use `useTranslate()`; non-component code uses `translate()` (reads current locale from settings). `TranslationMessage` objects (`{ key, params }`) are stored in data alongside rendered strings so errors/templates re-translate on locale change.
- Theming: `app/theme.ts` resolves `light`/`dark`/`system`, toggles `body.dark`/`body.light` and `data-ds-dark-theme`, syncs theme-color. Design tokens and color variables live in `app/theme.css` (e.g. `--dsw-static-*`, `--ds-control-height-*`), global styles in `app/global.css`. Component styles are CSS Modules; markdown rendering relies on shared global class names (`ds-markdown-*`) in `markdown.css` / `highlight.css`.
- Mobile support is first-class: viewport hooks in `app/viewport.ts` (visual viewport handling, preventing page scroll), responsive breakpoint at 768px, separate `MobileHeader`/`MobileSider` paths.
