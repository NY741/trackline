# Trackline

[![CI](https://github.com/NY741/trackline/actions/workflows/ci.yml/badge.svg)](https://github.com/NY741/trackline/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Local-first, keyboard-driven issue & sprint tracker** built with React 19 and strict TypeScript — featuring a 10,000-row virtualized list view, accessible drag-and-drop Kanban board, `Cmd+K` command palette, patch-based universal undo/redo, typed URL filter state, and resilient IndexedDB persistence.

> **Project status:** Milestone 1 (`M1 Domain & Store`) complete — pure TypeScript domain entities, branded IDs, Zod v4 workspace invariant schemas, fractional ordering, v1 mutation commands, and the Zustand + Immer 100-step coalescing patch undo/redo store are live. Follow implementation progress in [2026-12-29-trackline-design.md](./docs/superpowers/specs/2026-12-29-trackline-design.md).

---

## Engineering Highlights

- **Command Layer & Patch-Based Undo/Redo:** Every mutation flows through pure TypeScript commands (`src/domain/`) and Immer `produceWithPatches`, powering a 100-step undo/redo stack (with text coalescing and batch support), dirty-ID persistence tracking, and cross-tab sync from a single diff mechanism ([ADR 0002](./docs/adr/0002-zustand-command-layer.md), [ADR 0003](./docs/adr/0003-immer-patches-undo-persistence-sync.md)).
- **Enforced Feature-Sliced Architecture:** Seven layers (`app`, `features/*`, `domain`, `store`, `persistence`, `ui`, `lib`) guarded at compile/lint time by `eslint-plugin-boundaries` and programmatic Vitest boundary tests ([ADR 0001](./docs/adr/0001-feature-sliced-boundaries.md), [Architecture Guide](./docs/ARCHITECTURE.md)).
- **Local-First Write-Behind Persistence:** In-memory Zustand state serves the UI synchronously while Dexie batches IndexedDB writes every 300 ms, syncs open tabs via `BroadcastChannel`, and degrades gracefully under storage quota or private-mode restrictions ([ADR 0004](./docs/adr/0004-dexie-write-behind-persistence.md)).
- **Typed URL-Only Filter State:** TanStack Router + Zod keep filters, search, and sorting exclusively in the URL so deep links and browser history never drift ([ADR 0005](./docs/adr/0005-tanstack-router-typed-url-filters.md)).
- **Automated Quality Budgets:** WCAG 2.2 AA token contrast unit tests, Playwright Chromium + WebKit + `@axe-core/playwright` zero-violation checks, `size-limit` (`<= 180 kB` gzip initial JS), and Lighthouse CI (`>= 95` scores) run on every Pull Request ([ADR 0007](./docs/adr/0007-testing-strategy.md)).

## Architecture Overview

```mermaid
flowchart LR
  UI["features/* (React 19)"] -->|"dispatch(command, payload)"| Store["store (Zustand + Immer)"]
  Store -->|"produceWithPatches"| Domain["domain (pure TS commands)"]
  Store -->|"patches / inversePatches"| History["history (undo/redo)"]
  Store -->|"dirty entity IDs"| Persist["persistence (Dexie write-behind)"]
  Persist --> IDB[("IndexedDB")]
  Persist <-->|"BroadcastChannel"| Tabs["Sibling Tabs"]
  URL["URL Search Params (TanStack Router)"] -->|"Zod-validated filters"| UI
```

## Planned Keyboard Shortcuts

| Shortcut                                | Action                                     |
| --------------------------------------- | ------------------------------------------ |
| `Cmd/Ctrl + K`                          | Open command palette                       |
| `C`                                     | Create issue                               |
| `/`                                     | Focus search                               |
| `J` / `K` (`↓` / `↑`)                   | Move focus to next / previous issue        |
| `[` / `]` (`←` / `→`)                   | Move focus to previous / next board column |
| `Enter` / `E`                           | Open focused issue panel                   |
| `X` / `Shift + X`                       | Toggle selection / range-select issues     |
| `S` / `P` / `A` / `L`                   | Set status, priority, assignee, or label   |
| `G` then `B` / `L` / `S`                | Navigate to Board, List, or Settings       |
| `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` | Undo / Redo                                |
| `?`                                     | Open keyboard shortcut reference           |

## Getting Started

```bash
npm ci
npm run dev
```

### Quality & Test Scripts

| Command                         | Description                                                                                  |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run typecheck`             | Strict TypeScript check (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no `any`) |
| `npm run lint`                  | ESLint 9 strict type-checked + architectural boundaries (`--max-warnings=0`)                 |
| `npm run format:check`          | Prettier formatting check                                                                    |
| `npm run test:coverage`         | Vitest unit/component suite with V8 coverage thresholds                                      |
| `npm run build && npm run size` | Production build + `size-limit` (`<= 180 kB` gzip budget)                                    |
| `npm run e2e`                   | Playwright E2E + `@axe-core/playwright` WCAG 2.2 AA audit (Chromium & WebKit)                |

## Architecture Decision Records

1. [ADR 0001 — Feature-Sliced Structure with Enforced Layer Boundaries](./docs/adr/0001-feature-sliced-boundaries.md)
2. [ADR 0002 — Zustand Store with Explicit Command Layer](./docs/adr/0002-zustand-command-layer.md)
3. [ADR 0003 — Immer Patches for Undo/Redo, Persistence Diffs, and Multi-Tab Sync](./docs/adr/0003-immer-patches-undo-persistence-sync.md)
4. [ADR 0004 — Dexie/IndexedDB Write-Behind Persistence](./docs/adr/0004-dexie-write-behind-persistence.md)
5. [ADR 0005 — TanStack Router with Typed, URL-Only Filter State](./docs/adr/0005-tanstack-router-typed-url-filters.md)
6. [ADR 0006 — npm as Package Manager](./docs/adr/0006-npm-package-manager.md)
7. [ADR 0007 — Layered Testing Strategy](./docs/adr/0007-testing-strategy.md)

## Contributing & License

See [CONTRIBUTING.md](./CONTRIBUTING.md). Released under the [MIT License](./LICENSE).
