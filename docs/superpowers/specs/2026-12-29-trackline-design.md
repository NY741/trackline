# Trackline — Design Spec

- **Date:** 2026-12-29
- **Status:** Draft — awaiting review
- **Owner:** solo developer (portfolio project #1 of 4)

---

## 1. Purpose & Success Criteria

**What:** Trackline is a local-first, keyboard-driven issue & sprint tracker built with React + TypeScript. Board view, virtualized 10k-row list view, `Cmd+K` command palette, universal undo/redo, URL-synced filters, IndexedDB persistence.

**Why:** Flagship GitHub portfolio project targeting **Junior → Mid-level Frontend Engineer** roles. It must demonstrate engineering depth (state architecture, performance, accessibility, testing, tooling) — not just a pretty UI.

**Success criteria**
1. An interviewer opens the live link and sees a realistic, populated app in < 2 s, with no signup.
2. Within 30 s they can: drag an issue, press `Cmd+Z`, open `Cmd+K`, filter, and share the URL.
3. The README's "Engineering highlights" and ADRs give them 5+ concrete interview talking points.
4. All quality gates (types, lint, tests + coverage, bundle size, axe, Lighthouse ≥ 95) are green in CI and visible as badges / PR checks.
5. The PR history shows a disciplined, incremental, test-backed workflow.

**Constraints**
- Pure frontend; static deploy on Vercel. No backend, no auth.
- Single user; multi-tab aware.

---

## 2. Scope

### 2.1 In scope (v1)
1. **Issues** — title, Markdown description, status, priority, labels, assignee, sprint.
2. **Board view** — columns by status; drag-and-drop with `@dnd-kit` (pointer + keyboard).
3. **List view** — virtualized table (`@tanstack/react-virtual`) for 10k rows; sortable; multi-select.
4. **Filters & search** — status, priority, label, assignee, sprint, text query; stored in URL; shared between board and list.
5. **Command palette** (`Cmd/Ctrl+K`) + global keyboard shortcuts.
6. **Universal undo/redo** for every data mutation.
7. **Persistence** — IndexedDB via Dexie; seeded demo data; "Reset demo"; JSON export/import.
8. **Theming & a11y** — dark-first + light theme; WCAG 2.2 AA; reduced motion.

### 2.2 Out of scope (v1)
Authentication, backend/sync server, real-time collaboration, comments, attachments, timeline/Gantt view, saved views, notifications, i18n.

---

## 3. Tech Stack

| Concern | Choice |
|---|---|
| Build | Vite |
| Language | TypeScript (strict+) |
| UI | React 19 |
| Styling | Tailwind CSS + CSS custom-property design tokens |
| Primitives | Radix UI (Dialog, Popover, DropdownMenu, Tooltip, Toast, etc.) |
| Palette | `cmdk` |
| State | Zustand + Immer (patches enabled) |
| Routing | TanStack Router (typed search params, Zod validation) |
| Persistence | Dexie (IndexedDB) |
| Validation | Zod |
| DnD | `@dnd-kit/core` + `@dnd-kit/sortable` |
| Virtualization | `@tanstack/react-virtual` |
| Ordering | `fractional-indexing` |
| Markdown | `react-markdown` (lazy-loaded) |
| Stress data | `@faker-js/faker` (lazy-loaded) |
| Testing | Vitest, Testing Library, `user-event`, `fake-indexeddb`, Playwright, `@axe-core/playwright` |
| Quality | ESLint (typescript-eslint strict-type-checked, react-hooks, jsx-a11y, boundaries), Prettier, size-limit, Lighthouse CI |
| Git hooks | Husky, lint-staged, commitlint |
| Package manager | **npm** (`package-lock.json`, `npm ci` in CI) |
| Hosting | Vercel |

---

## 4. Architecture

### 4.1 Folder structure (feature-sliced)

```
src/
  app/            # providers, router, root layout, error boundaries
  features/
    issues/       # board, list, issue panel, issue-specific commands
    filters/      # filter bar, URL search schema, filter predicates
    palette/      # Cmd+K command palette
    shortcuts/    # keyboard shortcut registry & handler
    settings/     # theme, export/import, reset demo
  domain/         # pure TS: types, commands, ordering, Result type (no React)
  store/          # Zustand store, dispatch, history (undo/redo)
  persistence/    # Dexie db, migrations, write-behind queue, seed data, tab sync
  ui/             # shared Radix-based primitives (Button, Dialog, Kbd, ...)
  lib/            # generic utils (platform detection, ids, etc.)
```

### 4.2 Dependency rules (enforced by `eslint-plugin-boundaries`)

| Layer | May import from |
|---|---|
| `domain` | nothing in `src/` |
| `lib` | nothing in `src/` |
| `ui` | `lib` |
| `store` | `domain`, `lib` |
| `persistence` | `domain`, `lib` |
| `features/*` | `domain`, `store`, `ui`, `lib`, and **other features only via their `index.ts`** |
| `app` | everything |

- Components never touch Dexie. The wiring between `store` and `persistence` happens in `app/` (composition root), which subscribes persistence to store change events.
- A boundary violation fails lint (and therefore CI).

### 4.3 Architecture diagram

```mermaid
flowchart LR
  UI["features/* (React)"] -->|"dispatch(command, payload)"| Store["store (Zustand + Immer)"]
  Store -->|"run command, capture patches"| Domain["domain (pure TS commands)"]
  Store -->|"push {patches, inversePatches}"| History["history (undo/redo)"]
  Store -->|"changed ids"| Persist["persistence (Dexie write-behind)"]
  Store -->|"changed ids"| Tabs["BroadcastChannel"]
  Tabs -->|"remote change"| Store
  Persist --> IDB[("IndexedDB")]
  URL["URL search params (TanStack Router)"] -->|"filters"| UI
```

---

## 5. Domain Model

```ts
type IssueId = string & { readonly __brand: "IssueId" };
type LabelId = string & { readonly __brand: "LabelId" };
type MemberId = string & { readonly __brand: "MemberId" };
type SprintId = string & { readonly __brand: "SprintId" };

const STATUSES = ["backlog", "todo", "in_progress", "in_review", "done"] as const;
type Status = (typeof STATUSES)[number];

const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
type Priority = (typeof PRIORITIES)[number];

interface Issue {
  id: IssueId;
  key: string;            // "TRK-123", human-readable, unique
  title: string;          // 1..200 chars
  description: string;    // Markdown, may be empty
  status: Status;
  priority: Priority;
  labelIds: LabelId[];
  assigneeId: MemberId | null;
  sprintId: SprintId | null;
  order: string;          // fractional index, position within status column
  createdAt: number;      // epoch ms
  updatedAt: number;      // epoch ms
}

interface Label  { id: LabelId; name: string; color: string }   // color = token name
interface Member { id: MemberId; name: string; avatarUrl: string | null }
interface Sprint { id: SprintId; name: string; startDate: number; endDate: number }
```

- **"Current user"** is a fixed demo member (`me`); filter `assignee=me` resolves to it.
- **"Current sprint"** is the sprint whose date range contains today; `sprint=current` resolves to it.
- Every entity has a matching **Zod schema** used to validate persisted and imported data.
- `domain/` validation and query helpers return `Result<T, E>` (`{ ok: true, value } | { ok: false, error }`) and never throw; `Command.run` mutates a validated Immer draft (no-op if a target entity is missing).

---

## 6. State & Command Layer

### 6.1 Store shape

```ts
interface DataState {
  issues: Record<IssueId, Issue>;
  labels: Record<LabelId, Label>;
  members: Record<MemberId, Member>;
  sprints: Record<SprintId, Sprint>;
  nextIssueNumber: number;
}
interface StoreState {
  data: DataState;
  status: "loading" | "ready" | "memory-only" | "error";
  history: { past: HistoryEntry[]; future: HistoryEntry[] };
  dispatch: <P>(cmd: Command<P>, payload: P) => void;
  undo: () => void;
  redo: () => void;
}
```

UI-only state (selection, focused issue, open panels, theme) lives in a **separate** small Zustand store and is never part of history or persistence. Filters live **only in the URL**.

### 6.2 Commands

```ts
interface Command<P> {
  type: string;                        // e.g. "issue/move"
  label: (payload: P) => string;       // "Move TRK-12 to Done"
  run: (draft: DataState, payload: P) => void;   // Immer draft mutation
}
```

v1 commands: `issue/create`, `issue/update` (partial fields), `issue/move` (status + order), `issue/bulkUpdate`, `issue/bulkMove`, `issue/delete`, `issue/bulkDelete`, `label/create`, `data/replaceAll` (import/reset — clears history).

### 6.3 `dispatch` pipeline

1. `produceWithPatches(state.data, draft => cmd.run(draft, payload))`.
2. If no patches → no-op (nothing pushed).
3. Push `{ label, patches, inversePatches, issueIds, timestamp, coalesceKey? }` onto `past`; clear `future`.
4. Emit change event `{ changedIssueIds, deletedIssueIds }` → persistence + tab sync.

### 6.4 History rules

- Cap: **100** entries (oldest dropped).
- **Batch** commands produce a single entry (e.g. "Moved 12 issues").
- **Text coalescing:** `issue/update` for title/description carries a `coalesceKey` (`issueId:field`). Consecutive entries with the same key within **1000 ms** merge into one entry; blur ends the coalescing window.
- `undo` applies `inversePatches` and moves the entry to `future`; `redo` applies `patches` back. Both emit change events.
- `data/replaceAll` clears history.
- Every mutation shows a toast with an **Undo** action.

### 6.5 Multi-tab sync

- On each change event, persistence writes to IndexedDB, then posts `{ type: "issues-changed", ids, sourceTabId }` on a `BroadcastChannel("trackline")`.
- Receiving tabs reload those ids from Dexie and apply them **without** creating history entries.
- Receiving tabs **drop any local history entries whose `issueIds` intersect** the remotely changed ids (prevents undo from silently clobbering another tab's edit).
- Conflict policy: last write wins (documented in an ADR).

---

## 7. Persistence

### 7.1 Schema

```ts
db.version(1).stores({
  issues:  "id, key, status, sprintId, assigneeId, updatedAt",
  labels:  "id",
  members: "id",
  sprints: "id",
  meta:    "key"   // schemaVersion, seedVersion, nextIssueNumber
});
```

### 7.2 Flow

- **Hydrate:** on boot, read all tables in one transaction → validate with Zod → populate store → `status: "ready"`. UI renders skeletons while `loading`.
- **Write-behind:** change events accumulate changed/deleted ids; flushed every **300 ms** in a single `rw` transaction (`bulkPut` / `bulkDelete`). Flushed synchronously-as-possible on `pagehide` / `visibilitychange: hidden`.
- The store is the source of truth; the UI never awaits IndexedDB.

### 7.3 Migrations

- Each schema change = new `db.version(n)` with `.upgrade()`; each upgrade has an integration test (old fixture → expected new shape).
- `seedVersion` in `meta`: seed data is only written when the DB is empty; updating seed content never overwrites user data.

### 7.4 Failure modes

| Failure | Behavior |
|---|---|
| IndexedDB unavailable | `status: "memory-only"`; persistent banner "Changes won't be saved in this browser" |
| `QuotaExceededError` | Error toast with "Export JSON" action; store state preserved |
| Write transaction fails | Retry once; on second failure, error toast; store state preserved |
| Persisted data fails Zod validation | Recovery screen: "Data looks corrupted" → Export raw JSON / Reset demo data |
| Import file invalid | Toast listing first validation error; nothing changed |

### 7.5 Demo data

- **Default seed:** ~150 hand-written realistic issues for a fictional product team (6 members, 8 labels, 4 sprints: 2 past, 1 current, 1 future), stored as a typed TS module.
- **Stress dataset:** palette command "Load 10k stress dataset" lazy-imports faker, generates 10,000 issues with a **fixed seed** (deterministic), replaces data via `data/replaceAll`. README links to `/list?demo=10k` which triggers it.
- **Reset demo:** palette + settings; confirmation dialog; restores default seed.

---

## 8. Routing & URL State

| Route | View |
|---|---|
| `/` | redirect → `/board` |
| `/board` | Board view |
| `/list` | List view |
| `/board/issue/$key`, `/list/issue/$key` | Issue side panel over the respective view (closing returns to parent view, preserving filters) |
| `/issue/$key` | Redirects to `/board/issue/$key` so clean issue links always resolve |
| `/settings` | Settings |
| `*` | 404 with link home |

### Search params (shared by board & list)

```ts
const searchSchema = z.object({
  status:   csvEnum(STATUSES).optional(),
  priority: csvEnum(PRIORITIES).optional(),
  label:    csvString().optional(),
  assignee: csvString().optional(),   // member ids or "me" or "none"
  sprint:   z.string().optional(),    // sprint id, "current", or "none"
  q:        z.string().max(200).optional(),
  sort:     sortSchema.optional(),    // list only, e.g. "-updatedAt"
  demo:     z.literal("10k").optional(),
}).catch({});   // invalid values are dropped per-field, never crash
```

- URL is the **only** source of filter state.
- Text search uses `replace` navigation (debounced 200 ms); discrete filter changes use `push` so Back reverts them.
- Switching board ↔ list preserves search params.
- Filtering = pure predicate in `features/filters` (unit-tested), memoized on `(issues, search)`.

---

## 9. UX & Keyboard

### 9.1 Visual direction

Dense, minimal "developer tool" aesthetic (Linear / Raycast family): dark theme primary, crafted light theme, single accent color, tight spacing scale, monospace issue keys, subtle borders over shadows. All colors/spacing/radii/typography as CSS custom properties consumed by Tailwind.

### 9.2 Shortcut map

| Keys | Action | Scope |
|---|---|---|
| `Mod+K` | Command palette | global |
| `C` | Create issue | global |
| `/` | Focus search | global |
| `J` / `K`, `↓` / `↑` | Next / previous issue | board, list |
| `[` / `]`, `←` / `→` | Previous / next column | board |
| `Enter` / `E` | Open focused issue | board, list |
| `X` / `Shift+X` | Toggle select / range select | board, list |
| `S` `P` `A` `L` | Status / priority / assignee / label picker for focused or selected issues | board, list |
| `G` then `B` / `G` then `L` / `G` then `S` | Go to board / list / settings | global |
| `Mod+Z` / `Mod+Shift+Z` | Undo / redo | global |
| `Delete` / `Backspace` | Delete focused/selected (with Undo toast) | board, list |
| `Esc` | Close top overlay → clear selection | global |
| `?` | Shortcut help dialog | global |

- **Single registry** (`features/shortcuts`) defines id, keys, label, scope, and handler; palette, help dialog, and tooltips all read from it.
- Single-key shortcuts are disabled while focus is in an input, textarea, or contenteditable.
- `Mod` = `⌘` on macOS, `Ctrl` elsewhere; displayed hints adapt.
- Key sequences (`G` then `B`) time out after 1000 ms.

### 9.3 Focus & state rules

- Overlays trap focus and restore it to the invoker on close.
- Focused issue is visually distinct, auto-scrolled into view (including in the virtualized list), and preserved across undo/redo where the issue still exists.
- Board and list are each a single Tab stop with roving focus inside.
- Loading = skeletons; empty states are actionable ("No issues match these filters — Clear filters"); each route has an error boundary with a "Reload view" action.
- Toasts: `aria-live="polite"`, pause on hover/focus, contain Undo where applicable.

---

## 10. Accessibility & Performance Budgets

### 10.1 Accessibility (WCAG 2.2 AA)
- Semantic landmarks and native elements first; Radix for complex widgets.
- Virtualized list exposes `role="grid"` with `aria-rowcount` / `aria-rowindex`.
- Contrast ≥ 4.5:1 for text in both themes (token pairs verified by a unit test).
- DnD has keyboard equivalents and live-region announcements.
- `prefers-reduced-motion` respected; focus rings always visible (`:focus-visible`).
- **Zero axe violations** on all primary screens (enforced in e2e).

### 10.2 Performance budgets

| Metric | Budget | Enforced by |
|---|---|---|
| Lighthouse Perf / A11y / Best Practices | ≥ 95 each | Lighthouse CI on Vercel preview |
| LCP | < 1.5 s | Lighthouse CI |
| INP (10k dataset) | < 100 ms | manual profiling + documented in README |
| Initial JS (gzip) | ≤ 180 KB | size-limit |
| List scroll (10k) | 60 fps, ~50 DOM rows | e2e asserts DOM row count < 100 |
| Filter 10k issues | < 16 ms | Vitest benchmark-style test |

Techniques: narrow Zustand selectors with shallow equality; memoized derived data; `React.lazy` for issue panel, settings, Markdown renderer, faker; ids-indexed records for O(1) lookup.

---

## 11. Testing Strategy

| Layer | Tools | Target | Coverage |
|---|---|---|---|
| Unit | Vitest | `domain/`, history, filter predicates, search schema, Zod schemas, shortcut registry | ≥ 95% |
| Integration | Vitest + `fake-indexeddb` | persistence write-behind, migrations, corruption recovery, tab sync (mocked BroadcastChannel) | ≥ 85% |
| Component | Vitest + Testing Library + user-event | palette, pickers, issue panel, keyboard nav, focus management | ≥ 80% |
| E2E | Playwright (Chromium + WebKit) + axe | ~8 critical journeys (below) | journeys |

**E2E journeys:** (1) create issue via `C`; (2) drag issue to Done, then `Mod+Z`; (3) filter → reload → state restored from URL; (4) palette command execution; (5) full keyboard-only triage flow; (6) load 10k dataset and scroll; (7) open deep link `/list/issue/TRK-12`; (8) export → reset → import roundtrip. axe check runs on each primary screen.

**Rules**
- Query by role/label/text; `data-testid` only as last resort.
- Assert user-visible behavior, not implementation details.
- Deterministic: seeded data, fake timers / mocked clock.
- **TDD** (red → green → refactor) for `domain/`, `store/`, `persistence/`; tests in the same PR for UI components.
- Every bug fix starts with a failing regression test.
- Coverage thresholds enforced in Vitest config.

---

## 12. Code Conventions

- **tsconfig:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`.
- **No `any`** (lint error); use `unknown` + Zod / type guards.
- **No `as` casts** outside tests and one documented Dexie adapter module (plus branded-id constructors).
- Unions from `as const` arrays instead of `enum`.
- Branded ids.
- **Named exports only** (except files TanStack Router requires as default).
- Components ≲ 150 lines; logic in hooks; small props.

| Kind | Convention | Example |
|---|---|---|
| Component | `PascalCase.tsx` | `IssueRow.tsx` |
| Hook | `useCamelCase.ts` | `useFilteredIssues.ts` |
| Module | `kebab-case.ts` | `fractional-order.ts` |
| Test | colocated `*.test.ts(x)` | `IssueRow.test.tsx` |
| E2E | `e2e/*.spec.ts` | `e2e/undo.spec.ts` |
| Public feature API | `index.ts` | `features/issues/index.ts` |

- Lint: typescript-eslint `strict-type-checked` + `stylistic-type-checked`, react-hooks, jsx-a11y, boundaries, `consistent-type-imports`, import sorting. `--max-warnings=0`.
- Prettier for formatting.
- Comments explain **why**; significant decisions get an ADR.

---

## 13. Git Workflow

- **`main` (production):** always deployable; protected (no direct pushes, required CI checks). Receives completed milestones via release PRs from `dev` (merged with a merge commit so `dev` and `main` keep common Git ancestry across milestones) and tagged (`v0.1.0` … `v1.0.0`) with a generated `CHANGELOG.md`.
- **`dev` (integration):** active development branch; protected once CI lands in M0. Every task branches off `dev` and merges back into `dev`.
- **Short-lived task branches:** `feat/…`, `fix/…`, `test/…`, `refactor/…`, `chore/…`, `docs/…`; one implementation-plan task per branch; merge into `dev` within 1–3 days.
- **Conventional Commits** enforced by commitlint (Husky `commit-msg`); `pre-commit` runs lint-staged (Prettier + ESLint on staged files).
- **PR for every task into `dev`, even solo.** Squash-merge task PRs into `dev`; PR title is the Conventional Commit.
- PR template: *What / Why / How to test / Screenshots or GIF / Checklist* (tests added, a11y checked, size budget ok, ADR added if a decision was made).

---

## 14. CI/CD

`.github/workflows/ci.yml` on PRs and pushes to `main` and `dev`:

```
install (npm ci, cached) ─┬─ typecheck   (tsc --noEmit)
                          ├─ lint        (eslint --max-warnings=0, prettier --check)
                          ├─ test        (vitest run --coverage, thresholds)
                          ├─ build       (vite build + size-limit)
                          └─ e2e         (playwright chromium+webkit, axe; traces uploaded on failure)
```

- All jobs are required status checks on `main` and `dev`.
- Vercel: preview deployment per PR and on `dev`, production deployment on `main`.
- Lighthouse CI runs against the Vercel preview URL; fails under budget.
- Dependabot: weekly, grouped npm + GitHub Actions updates.

---

## 15. Documentation

- **README.md:** demo GIF, live + 10k-demo links, features, *Engineering highlights* (command layer & patch-based undo, virtualization, typed URL state, write-behind persistence & tab sync), stack with rationale, Mermaid architecture diagram, shortcut table, scripts, quality badges & scores.
- **docs/ARCHITECTURE.md:** layers, dependency rules, dispatch data flow.
- **docs/adr/NNNN-title.md:** Context / Decision / Consequences. Written **in the PR that introduces the decision**. Initial set (in the scaffold PR):
  1. Feature-sliced structure with enforced boundaries
  2. Zustand + command layer for state
  3. Immer patches for undo/redo, persistence, and sync
  4. Dexie/IndexedDB write-behind persistence (store as source of truth)
  5. TanStack Router with typed, URL-only filter state
  6. npm as package manager
  7. Testing strategy (TDD for logic, Testing Library for UI, Playwright + axe)
- **CONTRIBUTING.md:** branching, commits, PRs, local scripts.
- **LICENSE:** MIT.
- README is created early and updated at every milestone.

---

## 16. Milestones (high level — detailed in the implementation plan)

1. **M0 Foundation** — scaffold, tooling, CI, Vercel, design tokens, ADRs 1–7.
2. **M1 Domain & store** — types, schemas, commands, dispatch, history (TDD).
3. **M2 Persistence** — Dexie, hydrate, write-behind, seed, failure modes, tab sync.
4. **M3 List view** — virtualized list, selection, keyboard nav, URL filters & sort.
5. **M4 Board view** — columns, DnD (pointer + keyboard), ordering.
6. **M5 Issue panel** — create/edit, pickers, Markdown, deep links.
7. **M6 Palette & shortcuts** — registry, palette, help dialog, toasts with Undo.
8. **M7 Settings & polish** — theme toggle, export/import/reset, 10k demo, empty/error states.
9. **M8 Quality & launch** — e2e journeys, Lighthouse/axe budgets green, README/GIF, `v1.0.0`.
