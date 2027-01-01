# Trackline M1 Domain & Store Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Trackline's pure TypeScript domain layer (`src/domain/`) and patch-based Zustand + Immer state engine (`src/store/`) — delivering branded entity IDs, non-throwing `Result` helpers, fractional column ordering, Zod v4 entity & workspace invariant schemas, all 9 v1 pure mutation commands, a 100-step coalescing undo/redo data store with dirty-ID change events and multi-tab conflict pruning, and a separate ephemeral UI store.

**Architecture:** `src/domain/` remains framework-free TypeScript (`domain` imports nothing else in `src/` and forbids `react`, `zustand`, and `dexie`), modeling workspace data as ID-indexed records (`DataState`) mutated solely through declarative `Command<P>` objects and validated at system boundaries via Zod v4 schemas returning `Result<T, DomainError>`. `src/store/` executes those commands through Immer's `produceWithPatches`, driving a 100-entry undo/redo stack (with 1,000 ms text-edit coalescing and blur termination), emitting `{ changedIssueIds, deletedIssueIds, changedLabelIds, deletedLabelIds, isFullReplace }` events for M2 persistence/sync, pruning conflicting undo history on remote tab updates, and isolating ephemeral UI state (`theme`, `focusedIssueId`, `selectedIssueIds`, overlays) in a separate Zustand store.

**Tech Stack:** TypeScript 5.9 (strict+), React 19, Zod 4 (`^4.6.7`), Immer 11 (`^11.2.26`, `enablePatches()`), Zustand 5 (`^5.1.1`, `zustand/vanilla` + `zustand`), `fractional-indexing` 4 (`^4.0.0`), Vitest 5 + Testing Library + `@vitest/coverage-v8`, ESLint 9 (`strict-type-checked`, `stylistic-type-checked`, `eslint-plugin-boundaries` 7), `size-limit`, Playwright + `@axe-core/playwright`.

**Spec:** `docs/superpowers/specs/2026-12-29-trackline-design.md`

## Global Constraints

- Package manager: **npm** (`package-lock.json` committed; `npm ci` in CI).
- TypeScript compiler flags: `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `noImplicitOverride: true`, `noFallthroughCasesInSwitch: true`, `verbatimModuleSyntax: true`.
- **No `any`** (`@typescript-eslint/no-explicit-any: "error"`).
- **No `as` type assertions** outside `*.test.ts(x)` and one documented Dexie adapter module (plus branded-id constructors in `src/domain/ids.ts`).
- Unions from `as const` arrays instead of `enum`; branded entity IDs (`IssueId`, `LabelId`, `MemberId`, `SprintId`).
- **Named exports only** across `src/` (default exports are forbidden by `no-restricted-syntax`).
- `domain/` validation and query helpers return `Result<T, E>` (`{ ok: true, value } | { ok: false, error }`) and never throw; `Command.run` mutates a validated Immer draft (no-op if a target entity is missing).
- Layer import matrix (`eslint-plugin-boundaries`):
  - `domain` → `domain` only (zero imports from `lib`, `ui`, `store`, `persistence`, `features/*`, `app`, `react`, `zustand`, or `dexie`)
  - `lib` → `lib` only
  - `ui` → `ui`, `lib`
  - `store` → `store`, `domain`, `lib`
  - `persistence` → `persistence`, `domain`, `lib`
  - `features/<name>` → own `features/<name>`, other `features/<other>` **only via `src/features/<other>/index.ts`**, plus `domain`, `store`, `ui`, `lib`
  - `app` → everything in `src/`
- History rules: cap **100** entries (oldest dropped); batch commands produce 1 entry; `issue/update` for `title` or `description` carries `coalesceKey` (`${issueId}:${field}`) merging consecutive entries within **1000 ms** until blur (`endCoalesce()`); `data/replaceAll` clears history; remote tab changes apply without creating history entries and drop local history entries whose `issueIds` intersect remotely changed IDs.
- Quality & performance budgets: Vitest V8 coverage thresholds (`lines >= 85%`, `functions >= 85%`, `statements >= 85%`, `branches >= 80%`, targeting `>= 95%` on `domain/` and `store/`); Initial JS (gzip) ≤ **180 KB** (`npm run size`); zero WCAG 2.2 AA axe violations in dark and light themes (`npm run e2e`).
- Git workflow: **One short-lived branch and Pull Request per task targeting `dev`** (Conventional Commits, squash-merged into `dev` once CI passes), followed by a **Milestone Release Pull Request (`dev → main`)** merged with a merge commit (`--merge`) and tagged `v0.2.0`.

## Review Focus

1. **Locale collation (`localeCompare`) or inverted bounds corrupting fractional order keys across uppercase/lowercase ASCII boundaries (`"Z9"` vs `"a0"`):** `fractional-indexing` keys rely strictly on ASCII code-unit order (`"0".."9" < "A".."Z" < "a".."z"`), where `"Z9" < "a0"`, whereas `String.prototype.localeCompare` sorts `"a0"` before `"Z9"` in standard English locales — and `fractional-indexing` v4 silently swaps inverted non-null bounds instead of rejecting `after >= before`. `src/domain/fractional-order.test.ts` (Task 1) pins strict ASCII code-unit comparison across `"Z9"` / `"a0"` and `"a9"` / `"aA"` boundaries and asserts `betweenOrderKeys("a1", "a0")` and `betweenOrderKeys("a0", "a0")` return `err({ code: "INVALID_ORDER_BOUNDS", ... })`.
2. **Imported or persisted `DataState` passing per-entity validation while violating cross-entity workspace invariants:** Structurally valid records can still contain mismatched map keys (`issues["iss-1"].id === "iss-2"`), duplicate human keys (`"TRK-4"` on two issues), `nextIssueNumber <= maxExistingKeyNumber` (causing the next `issue/create` to collide on `"TRK-4"`), inverted sprint dates (`endDate < startDate`), or dangling `labelIds` / `assigneeId` / `sprintId` references. `src/domain/schemas.test.ts` (Task 2) pins each of these corrupted inputs and asserts `parseDataState` returns `ok: false` with the exact offending field path.
3. **Coalesced text edits (`issue/update` on `title`/`description`) concatenating `inversePatches` in forward order or coalescing across an input blur (`endCoalesce`):** Merging two consecutive `produceWithPatches` steps requires prepending newer inverse patches (`[...nextInversePatches, ...prev.inversePatches]`) so `undo()` unwinds from latest state back to pre-burst state; concatenating them in forward order leaves stale mid-burst text behind. `src/store/data-store.test.ts` (Task 4) pins a 3-keystroke burst within 1,000 ms followed by single `undo()` (restoring exact pre-burst `title` and `updatedAt`), single `redo()` (restoring final `title` and `updatedAt`), and `endCoalesce()` forcing the next edit within 1,000 ms onto a separate undo entry.
4. **Sub-property array removals (removing one label from `issue.labelIds`) misclassified as whole-issue deletions in `StoreChangeEvent`:** Removing an element from `issue.labelIds` emits an Immer patch `{ op: "remove", path: ["issues", issueId, "labelIds", index] }`. Naive `op === "remove"` checks would place `issueId` into `deletedIssueIds` and cause M2 IndexedDB persistence to delete the entire issue. `src/store/history.test.ts` and `src/store/data-store.test.ts` (Task 4) classify touched IDs by post-mutation existence (`Object.hasOwn(nextData.issues, id)`) and pin label removal emitting `changedIssueIds: [issueId]` with `deletedIssueIds: []`.
5. **No-op commands bumping `updatedAt` (pushing phantom undo steps) or remote tab sync (`applyRemoteChanges`) leaving stale local undo/redo entries or re-emitting local change events:** Dispatching `issue/update` or `issue/move` with values identical to current state must not touch `updatedAt` or push onto `history.past`, and `applyRemoteChanges` must update `data` silently (zero `StoreChangeEvent` emissions to prevent `BroadcastChannel` ping-pong loops) while pruning any `past` or `future` entries whose `issueIds` intersect the remotely modified/deleted IDs. Pinned in `src/domain/commands.test.ts` (Task 3) and `src/store/data-store.test.ts` (Task 4).

---

## File Map (M1 Domain & Store)

- `package.json` & `package-lock.json` — add runtime dependencies `zod`, `immer`, `zustand`, and `fractional-indexing`.
- `eslint.config.mjs` & `src/lib/boundaries.test.ts` — allow branded-ID `as` casts strictly inside `src/domain/ids.ts` (`objectLiteralTypeAssertions: "never"`) per Spec §12 while keeping `assertionStyle: "never"` everywhere else in `src/`, pinned by boundary tests.
- `src/domain/result.ts` & `src/domain/result.test.ts` — non-throwing `Result<T, E>` discriminated union, `DomainErrorCode`, `DomainError`, and combinators (`ok`, `err`, `mapResult`, `andThenResult`, `unwrapOr`).
- `src/domain/ids.ts` & `src/domain/ids.test.ts` — branded ID types (`IssueId`, `LabelId`, `MemberId`, `SprintId`), validated parsers (`parseIssueId`, `parseLabelId`, `parseMemberId`, `parseSprintId`), internal brand constructors for verified strings, and `TRK-<N>` key helpers (`formatIssueKey`, `parseIssueKeyNumber`).
- `src/domain/types.ts` — canonical `STATUSES`, `PRIORITIES`, `LABEL_COLOR_TOKENS`, human-readable display label maps, filter alias constants (`"me"`, `"current"`, `"none"`), entity interfaces (`Issue`, `Label`, `Member`, `Sprint`), `DataState`, `Command<P>`, `createEmptyDataState()`, and `findCurrentSprint()`.
- `src/domain/fractional-order.ts` & `src/domain/fractional-order.test.ts` — ASCII code-unit `compareOrderKeys`, `isValidOrderKey`, `initialOrderKey`, `Result`-returning `betweenOrderKeys` & `betweenOrderKeysN`, and `nextOrderForStatus`.
- `src/domain/schemas.ts` & `src/domain/schemas.test.ts` — Zod v4 schemas for branded IDs, entities, and `DataState` (with cross-entity key, uniqueness, `nextIssueNumber`, date-range, and foreign-key refinements) wrapped in non-throwing `parseIssue`, `parseLabel`, `parseMember`, `parseSprint`, and `parseDataState` helpers.
- `src/domain/commands.ts` & `src/domain/commands.test.ts` — all 9 v1 pure `Command<P>` implementations (`issue/create`, `issue/update`, `issue/move`, `issue/bulkUpdate`, `issue/bulkMove`, `issue/delete`, `issue/bulkDelete`, `label/create`, `data/replaceAll`) and their typed payload interfaces.
- `src/domain/index.ts` — public barrel exporting the `src/domain` API (replaces `src/domain/.gitkeep`).
- `src/store/history.ts` & `src/store/history.test.ts` — `HistoryEntry`, `HistoryStacks`, `StoreChangeEvent`, 100-entry `pushHistoryEntry` with 1,000 ms `coalesceKey` merging, `extractChangeEvent`, and `pruneConflictingHistory`.
- `src/store/data-store.ts` & `src/store/data-store.test.ts` — `enablePatches()`, `createDataStore`, `dataStore`, and `useDataStore` implementing `dispatch`, `undo`, `redo`, `endCoalesce`, `hydrate`, `setStatus`, `applyRemoteChanges`, and `subscribeToChanges`.
- `src/store/ui-store.ts` & `src/store/ui-store.test.ts` — separate ephemeral Zustand store (`createUiStore`, `uiStore`, `useUiStore`) for `theme`, `focusedIssueId`, `selectedIssueIds` (toggle, Shift-range, clear), and overlay open flags.
- `src/store/index.ts` — public barrel exporting the `src/store` API (replaces `src/store/.gitkeep`).
- `src/app/App.tsx`, `src/app/App.test.tsx`, `README.md` — connect the foundation header's theme switcher to `useUiStore` (verifying Zustand inside the real app bundle and E2E suite) and update `README.md` status to `M1 Domain & Store`.

---

### Task 1: Domain Primitives — `Result`, Branded IDs, Core Types & Fractional Ordering

**Branch:** `feat/m1-domain-primitives`

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `eslint.config.mjs`
- Modify: `src/lib/boundaries.test.ts`
- Delete: `src/domain/.gitkeep`
- Create: `src/domain/result.ts`
- Create: `src/domain/result.test.ts`
- Create: `src/domain/ids.ts`
- Create: `src/domain/ids.test.ts`
- Create: `src/domain/types.ts`
- Create: `src/domain/fractional-order.ts`
- Create: `src/domain/fractional-order.test.ts`

**Interfaces:**
- Consumes: existing M0 ESLint/TypeScript/Vitest toolchain.
- Produces:
  - `DomainErrorCode`, `DomainError`, `Result<T, E = DomainError>`, `ok<T>(value: T)`, `err<E>(error: E)`, `mapResult`, `andThenResult`, `unwrapOr` in `src/domain/result.ts`
  - `IssueId`, `LabelId`, `MemberId`, `SprintId`, `ISSUE_KEY_PREFIX`, `isValidEntityIdToken`, `brandIssueId`, `brandLabelId`, `brandMemberId`, `brandSprintId`, `parseIssueId`, `parseLabelId`, `parseMemberId`, `parseSprintId`, `formatIssueKey`, `parseIssueKeyNumber` in `src/domain/ids.ts`
  - `STATUSES`, `Status`, `STATUS_LABELS`, `PRIORITIES`, `Priority`, `PRIORITY_LABELS`, `LABEL_COLOR_TOKENS`, `LabelColorToken`, `CURRENT_USER_ALIAS`, `CURRENT_SPRINT_ALIAS`, `UNASSIGNED_ALIAS`, `ISSUE_TITLE_MAX_LENGTH`, `LABEL_NAME_MAX_LENGTH`, `MEMBER_NAME_MAX_LENGTH`, `SPRINT_NAME_MAX_LENGTH`, `Issue`, `Label`, `Member`, `Sprint`, `DataState`, `Command<P>`, `createEmptyDataState()`, `findCurrentSprint(sprints, nowMs)` in `src/domain/types.ts`
  - `compareOrderKeys(a, b)`, `isValidOrderKey(key)`, `initialOrderKey()`, `betweenOrderKeys(after, before)`, `betweenOrderKeysN(after, before, count)`, `nextOrderForStatus(issues, status, excludeIds?)` in `src/domain/fractional-order.ts`

- [ ] **Step 1: Sync `dev` with `origin/main`, create branch `feat/m1-domain-primitives`, and install M1 runtime packages**

Run:
```powershell
git checkout dev
git pull origin dev
git merge --ff-only origin/main
git push origin dev
git checkout -b feat/m1-domain-primitives
npm install zod@^4.6.7 immer@^11.2.26 zustand@^5.1.1 fractional-indexing@^4.0.0
Remove-Item src/domain/.gitkeep
```
Expected: `dev` fast-forwards cleanly to `origin/main` (`v0.1.0`), branch `feat/m1-domain-primitives` is active, `zod`, `immer`, `zustand`, and `fractional-indexing` are added to `dependencies` in `package.json`, and `src/domain/.gitkeep` is removed.

- [ ] **Step 2: Scope branded-ID constructor `as` assertions in `eslint.config.mjs` and add the failing boundary test**

Add a test case in `src/lib/boundaries.test.ts` (inside `describe("Architectural boundary rules & commit conventions", ...)` before the closing `});`):

```ts
  it("allows branded-id type assertions only in src/domain/ids.ts and forbids them elsewhere", async () => {
    const allowedIdsErrors = await lintFile(
      "src/domain/ids.ts",
      'export type IssueId = string & { readonly __brand: "IssueId" };\nexport function brand(raw: string): IssueId {\n  return raw as IssueId;\n}\n',
    );
    expect(allowedIdsErrors).toEqual([]);

    const forbiddenDomainCastErrors = await lintFile(
      "src/domain/bad-cast.ts",
      'export const BAD = "x" as string;\n',
    );
    expect(
      forbiddenDomainCastErrors.some((e) =>
        e.startsWith("@typescript-eslint/consistent-type-assertions:"),
      ),
    ).toBe(true);
  });
```

Run:
```powershell
npx vitest run src/lib/boundaries.test.ts
```
Expected: FAIL on `allows branded-id type assertions only in src/domain/ids.ts` because `eslint.config.mjs` currently forbids `as` in `src/domain/ids.ts`.

Now update `eslint.config.mjs` by adding a scoped block right after the `files: ["src/domain/**/*.{ts,tsx}"]` block (before `files: ["**/*.test.{ts,tsx}", "e2e/**/*.ts"]`):

```js
  {
    files: ["src/domain/ids.ts"],
    rules: {
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        {
          assertionStyle: "as",
          objectLiteralTypeAssertions: "never",
        },
      ],
    },
  },
```

Run:
```powershell
npx vitest run src/lib/boundaries.test.ts
```
Expected: PASS (all boundary tests green).

- [ ] **Step 3: Write failing unit tests for `Result`, branded IDs, `findCurrentSprint`, and fractional ordering (Red)**

Create `src/domain/result.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import {
  andThenResult,
  type DomainError,
  err,
  mapResult,
  ok,
  type Result,
  unwrapOr,
} from "./result.ts";

describe("Result helpers", () => {
  it("constructs ok and err values and maps ok values without mutating err", () => {
    const success: Result<number> = ok(21);
    const mapped = mapResult(success, (n) => n * 2);
    expect(mapped).toEqual({ ok: true, value: 42 });
    expect(unwrapOr(mapped, 0)).toBe(42);

    const failureError: DomainError = {
      code: "INVALID_ID",
      message: "ID cannot be empty",
    };
    const failure: Result<number> = err(failureError);
    expect(mapResult(failure, (n) => n * 2)).toEqual({
      ok: false,
      error: failureError,
    });
    expect(unwrapOr(failure, 99)).toBe(99);
  });

  it("chains dependent computations with andThenResult and short-circuits on first error", () => {
    const parsePositive = (n: number): Result<number> =>
      n > 0
        ? ok(n)
        : err({ code: "VALIDATION_ERROR", message: "Expected positive number" });

    expect(andThenResult(ok(5), (n) => parsePositive(n - 2))).toEqual({
      ok: true,
      value: 3,
    });
    expect(andThenResult(ok(2), (n) => parsePositive(n - 5))).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "Expected positive number" },
    });
    const initialErr: Result<number> = err({
      code: "INVALID_ID",
      message: "bad id",
    });
    expect(andThenResult(initialErr, (n) => parsePositive(n))).toEqual(initialErr);
  });
});
```

Create `src/domain/ids.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import {
  formatIssueKey,
  parseIssueId,
  parseIssueKeyNumber,
  parseLabelId,
  parseMemberId,
  parseSprintId,
} from "./ids.ts";
import { createEmptyDataState, findCurrentSprint, type Sprint } from "./types.ts";

describe("Branded IDs, issue keys, and sprint queries", () => {
  it("parses and trims valid entity IDs across all four branded types", () => {
    expect(parseIssueId("  iss-101  ")).toEqual({ ok: true, value: "iss-101" });
    expect(parseLabelId("lbl-bug")).toEqual({ ok: true, value: "lbl-bug" });
    expect(parseMemberId("me")).toEqual({ ok: true, value: "me" });
    expect(parseSprintId("spr-2027-q1")).toEqual({
      ok: true,
      value: "spr-2027-q1",
    });
  });

  it("rejects empty, whitespace-containing, overly long, or control-char IDs", () => {
    expect(parseIssueId("   ").ok).toBe(false);
    expect(parseLabelId("has space").ok).toBe(false);
    expect(parseMemberId("bad\u0007id").ok).toBe(false);
    expect(parseSprintId("bad\u007fid").ok).toBe(false);
    expect(parseIssueId("x".repeat(65)).ok).toBe(false);
  });

  it("formats and parses TRK-N issue keys strictly", () => {
    expect(formatIssueKey(1)).toBe("TRK-1");
    expect(formatIssueKey(123)).toBe("TRK-123");

    expect(parseIssueKeyNumber("TRK-1")).toEqual({ ok: true, value: 1 });
    expect(parseIssueKeyNumber("TRK-420")).toEqual({ ok: true, value: 420 });

    expect(parseIssueKeyNumber("TRK-0").ok).toBe(false);
    expect(parseIssueKeyNumber("TRK-01").ok).toBe(false);
    expect(parseIssueKeyNumber("ISS-12").ok).toBe(false);
    expect(parseIssueKeyNumber("trk-12").ok).toBe(false);
    expect(parseIssueKeyNumber("TRK-999999999999999999999").ok).toBe(false);
  });

  it("creates an empty DataState and resolves the current sprint containing nowMs", () => {
    const empty = createEmptyDataState();
    expect(empty).toEqual({
      issues: {},
      labels: {},
      members: {},
      sprints: {},
      nextIssueNumber: 1,
    });
    expect(findCurrentSprint(empty.sprints, 1_500)).toBeNull();

    const s1Result = parseSprintId("spr-1");
    const s2Result = parseSprintId("spr-2");
    if (!s1Result.ok || !s2Result.ok) {
      throw new Error("Unexpected sprint id failure");
    }

    const sprint1: Sprint = {
      id: s1Result.value,
      name: "Sprint 1",
      startDate: 1_000,
      endDate: 2_000,
    };
    const sprint2: Sprint = {
      id: s2Result.value,
      name: "Sprint 2",
      startDate: 2_001,
      endDate: 3_000,
    };
    const sprints = {
      [sprint2.id]: sprint2,
      [sprint1.id]: sprint1,
    };

    expect(findCurrentSprint(sprints, 1_000)).toEqual(sprint1);
    expect(findCurrentSprint(sprints, 2_000)).toEqual(sprint1);
    expect(findCurrentSprint(sprints, 2_500)).toEqual(sprint2);
    expect(findCurrentSprint(sprints, 5_000)).toBeNull();
  });
});
```

Create `src/domain/fractional-order.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import {
  betweenOrderKeys,
  betweenOrderKeysN,
  compareOrderKeys,
  initialOrderKey,
  isValidOrderKey,
  nextOrderForStatus,
} from "./fractional-order.ts";
import { brandIssueId } from "./ids.ts";
import type { Issue } from "./types.ts";

describe("Fractional ordering", () => {
  it("compares keys strictly by ASCII code units rather than localeCompare across case boundaries", () => {
    expect(compareOrderKeys("Z9", "a0")).toBe(-1);
    expect(compareOrderKeys("a0", "Z9")).toBe(1);
    expect(compareOrderKeys("a9", "aA")).toBe(-1);
    expect(compareOrderKeys("a0", "a0")).toBe(0);

    const beforeFirst = betweenOrderKeys(null, "a0");
    expect(beforeFirst.ok).toBe(true);
    if (!beforeFirst.ok) return;

    // Repeated prepends eventually cross into uppercase heads ("Z...");
    // ASCII sort must keep every prepended key strictly smaller.
    let cursor = "a0";
    for (let i = 0; i < 35; i += 1) {
      const prev = betweenOrderKeys(null, cursor);
      expect(prev.ok).toBe(true);
      if (!prev.ok) return;
      expect(compareOrderKeys(prev.value, cursor)).toBe(-1);
      cursor = prev.value;
    }
    expect(cursor.startsWith("Z")).toBe(true);
    expect(compareOrderKeys(cursor, "a0")).toBe(-1);
  });

  it("generates monotonic keys for start, middle, end, and N-key batches", () => {
    const first = initialOrderKey();
    expect(first).toBe("a0");
    expect(isValidOrderKey(first)).toBe(true);

    const second = betweenOrderKeys(first, null);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(compareOrderKeys(first, second.value)).toBe(-1);

    const middle = betweenOrderKeys(first, second.value);
    expect(middle.ok).toBe(true);
    if (!middle.ok) return;
    expect(compareOrderKeys(first, middle.value)).toBe(-1);
    expect(compareOrderKeys(middle.value, second.value)).toBe(-1);

    const batch = betweenOrderKeysN(first, middle.value, 4);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.value).toHaveLength(4);

    const sequence = [first, ...batch.value, middle.value, second.value];
    for (let i = 1; i < sequence.length; i += 1) {
      const prevKey = sequence[i - 1];
      const nextKey = sequence[i];
      if (prevKey === undefined || nextKey === undefined) {
        throw new Error("Unexpected undefined key");
      }
      expect(compareOrderKeys(prevKey, nextKey)).toBe(-1);
    }

    expect(betweenOrderKeysN(null, null, 0)).toEqual({ ok: true, value: [] });
  });

  it("rejects inverted bounds, equal bounds, malformed keys, and invalid batch counts without throwing", () => {
    expect(isValidOrderKey("")).toBe(false);
    expect(isValidOrderKey("a00")).toBe(false);
    expect(isValidOrderKey("invalid!")).toBe(false);

    const inverted = betweenOrderKeys("a1", "a0");
    expect(inverted).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_ORDER_BOUNDS" }),
    });

    const equal = betweenOrderKeys("a0", "a0");
    expect(equal).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_ORDER_BOUNDS" }),
    });

    expect(betweenOrderKeys("a00", null)).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_ORDER_KEY" }),
    });
    expect(betweenOrderKeys(null, "a00")).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_ORDER_KEY" }),
    });

    expect(betweenOrderKeysN("a1", "a0", 2).ok).toBe(false);
    expect(betweenOrderKeysN("a0", null, -1).ok).toBe(false);
    expect(betweenOrderKeysN("a0", null, 1.5).ok).toBe(false);
    expect(betweenOrderKeysN("a00", null, 2).ok).toBe(false);
  });

  it("computes nextOrderForStatus at the tail of the target status column while respecting excludeIds", () => {
    const id1 = brandIssueId("iss-1");
    const id2 = brandIssueId("iss-2");
    const id3 = brandIssueId("iss-3");

    const baseIssue = (
      id: typeof id1,
      status: Issue["status"],
      order: string,
    ): Issue => ({
      id,
      key: "TRK-1",
      title: "Issue",
      description: "",
      status,
      priority: "none",
      labelIds: [],
      assigneeId: null,
      sprintId: null,
      order,
      createdAt: 1,
      updatedAt: 1,
    });

    const issues = {
      [id1]: baseIssue(id1, "todo", "a0"),
      [id2]: baseIssue(id2, "todo", "a2"),
      [id3]: baseIssue(id3, "done", "a9"),
    };

    expect(nextOrderForStatus(issues, "in_progress")).toBe("a0");

    const nextTodo = nextOrderForStatus(issues, "todo");
    expect(compareOrderKeys("a2", nextTodo)).toBe(-1);

    const nextTodoExcludingId2 = nextOrderForStatus(
      issues,
      "todo",
      new Set([id2]),
    );
    expect(compareOrderKeys("a0", nextTodoExcludingId2)).toBe(-1);
    expect(compareOrderKeys(nextTodoExcludingId2, "a2")).toBe(-1);
  });
});
```

Run:
```powershell
npx vitest run src/domain/result.test.ts src/domain/ids.test.ts src/domain/fractional-order.test.ts
```
Expected: FAIL because `src/domain/result.ts`, `src/domain/ids.ts`, `src/domain/types.ts`, and `src/domain/fractional-order.ts` do not exist yet.

- [ ] **Step 4: Implement `result.ts`, `ids.ts`, `types.ts`, and `fractional-order.ts` (Green)**

Create `src/domain/result.ts`:
```ts
export type DomainErrorCode =
  | "INVALID_ID"
  | "INVALID_ISSUE_KEY"
  | "INVALID_ORDER_KEY"
  | "INVALID_ORDER_BOUNDS"
  | "VALIDATION_ERROR";

export interface DomainError {
  readonly code: DomainErrorCode;
  readonly message: string;
  readonly path?: readonly (string | number)[] | undefined;
}

export type Result<T, E = DomainError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function mapResult<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => U,
): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result;
}

export function andThenResult<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => Result<U, E>,
): Result<U, E> {
  return result.ok ? fn(result.value) : result;
}

export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback;
}
```

Create `src/domain/ids.ts`:
```ts
import { type DomainError, err, ok, type Result } from "./result.ts";

export type IssueId = string & { readonly __brand: "IssueId" };
export type LabelId = string & { readonly __brand: "LabelId" };
export type MemberId = string & { readonly __brand: "MemberId" };
export type SprintId = string & { readonly __brand: "SprintId" };

export const ISSUE_KEY_PREFIX = "TRK" as const;
const ENTITY_ID_MAX_LENGTH = 64;
const ISSUE_KEY_PATTERN = /^TRK-([1-9]\d*)$/;

export function isValidEntityIdToken(trimmed: string): boolean {
  if (trimmed.length === 0 || trimmed.length > ENTITY_ID_MAX_LENGTH) {
    return false;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || /\s/.test(trimmed[i] ?? "")) {
      return false;
    }
  }
  return true;
}

export function brandIssueId(validatedId: string): IssueId {
  return validatedId as IssueId;
}

export function brandLabelId(validatedId: string): LabelId {
  return validatedId as LabelId;
}

export function brandMemberId(validatedId: string): MemberId {
  return validatedId as MemberId;
}

export function brandSprintId(validatedId: string): SprintId {
  return validatedId as SprintId;
}

function parseBrandedId<T extends string>(
  raw: string,
  kind: string,
  brandFn: (validated: string) => T,
): Result<T, DomainError> {
  const trimmed = raw.trim();
  if (!isValidEntityIdToken(trimmed)) {
    return err({
      code: "INVALID_ID",
      message: `${kind} must be 1..${String(ENTITY_ID_MAX_LENGTH)} non-whitespace printable characters.`,
    });
  }
  return ok(brandFn(trimmed));
}

export function parseIssueId(raw: string): Result<IssueId, DomainError> {
  return parseBrandedId(raw, "IssueId", brandIssueId);
}

export function parseLabelId(raw: string): Result<LabelId, DomainError> {
  return parseBrandedId(raw, "LabelId", brandLabelId);
}

export function parseMemberId(raw: string): Result<MemberId, DomainError> {
  return parseBrandedId(raw, "MemberId", brandMemberId);
}

export function parseSprintId(raw: string): Result<SprintId, DomainError> {
  return parseBrandedId(raw, "SprintId", brandSprintId);
}

export function formatIssueKey(issueNumber: number): string {
  return `${ISSUE_KEY_PREFIX}-${String(issueNumber)}`;
}

export function parseIssueKeyNumber(key: string): Result<number, DomainError> {
  const match = ISSUE_KEY_PATTERN.exec(key);
  const digits = match?.[1];
  if (digits === undefined) {
    return err({
      code: "INVALID_ISSUE_KEY",
      message: `Issue key "${key}" must match TRK-<positive integer>.`,
    });
  }
  const parsed = Number(digits);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return err({
      code: "INVALID_ISSUE_KEY",
      message: `Issue key "${key}" exceeds safe integer bounds.`,
    });
  }
  return ok(parsed);
}
```

Create `src/domain/types.ts`:
```ts
import type { IssueId, LabelId, MemberId, SprintId } from "./ids.ts";

export const STATUSES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Readonly<Record<Status, string>> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
};

export const PRIORITIES = [
  "none",
  "low",
  "medium",
  "high",
  "urgent",
] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Readonly<Record<Priority, string>> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const LABEL_COLOR_TOKENS = [
  "blue",
  "violet",
  "teal",
  "green",
  "amber",
  "orange",
  "red",
  "pink",
  "slate",
] as const;
export type LabelColorToken = (typeof LABEL_COLOR_TOKENS)[number];

export const CURRENT_USER_ALIAS = "me" as const;
export const CURRENT_SPRINT_ALIAS = "current" as const;
export const UNASSIGNED_ALIAS = "none" as const;

export const ISSUE_TITLE_MAX_LENGTH = 200;
export const LABEL_NAME_MAX_LENGTH = 40;
export const MEMBER_NAME_MAX_LENGTH = 80;
export const SPRINT_NAME_MAX_LENGTH = 80;

export interface Issue {
  id: IssueId;
  key: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  labelIds: LabelId[];
  assigneeId: MemberId | null;
  sprintId: SprintId | null;
  order: string;
  createdAt: number;
  updatedAt: number;
}

export interface Label {
  id: LabelId;
  name: string;
  color: string;
}

export interface Member {
  id: MemberId;
  name: string;
  avatarUrl: string | null;
}

export interface Sprint {
  id: SprintId;
  name: string;
  startDate: number;
  endDate: number;
}

export interface DataState {
  issues: Record<IssueId, Issue>;
  labels: Record<LabelId, Label>;
  members: Record<MemberId, Member>;
  sprints: Record<SprintId, Sprint>;
  nextIssueNumber: number;
}

export interface Command<P> {
  readonly type: string;
  readonly label: (payload: P, state?: Readonly<DataState>) => string;
  readonly run: (draft: DataState, payload: P) => void;
  readonly coalesceKey?: ((payload: P) => string | undefined) | undefined;
  readonly resetsHistory?: boolean | undefined;
}

export function createEmptyDataState(): DataState {
  return {
    issues: {},
    labels: {},
    members: {},
    sprints: {},
    nextIssueNumber: 1,
  };
}

export function findCurrentSprint(
  sprints: Readonly<Record<SprintId, Sprint>>,
  nowMs: number,
): Sprint | null {
  let chosen: Sprint | null = null;
  for (const sprint of Object.values(sprints)) {
    if (sprint === undefined) {
      continue;
    }
    if (sprint.startDate <= nowMs && nowMs <= sprint.endDate) {
      if (
        chosen === null ||
        sprint.startDate < chosen.startDate ||
        (sprint.startDate === chosen.startDate && sprint.id < chosen.id)
      ) {
        chosen = sprint;
      }
    }
  }
  return chosen;
}
```

Create `src/domain/fractional-order.ts`:
```ts
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

import type { IssueId } from "./ids.ts";
import { type DomainError, err, ok, type Result } from "./result.ts";
import type { Issue, Status } from "./types.ts";

export function compareOrderKeys(a: string, b: string): -1 | 0 | 1 {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

export function initialOrderKey(): string {
  return generateKeyBetween(null, null);
}

export function isValidOrderKey(key: string): boolean {
  if (key.length === 0) {
    return false;
  }
  try {
    generateKeyBetween(key, null);
    return true;
  } catch {
    return false;
  }
}

function validateOrderBounds(
  after: string | null,
  before: string | null,
): DomainError | null {
  if (after !== null && !isValidOrderKey(after)) {
    return {
      code: "INVALID_ORDER_KEY",
      message: `Invalid lower-bound fractional order key "${after}".`,
    };
  }
  if (before !== null && !isValidOrderKey(before)) {
    return {
      code: "INVALID_ORDER_KEY",
      message: `Invalid upper-bound fractional order key "${before}".`,
    };
  }
  if (
    after !== null &&
    before !== null &&
    compareOrderKeys(after, before) >= 0
  ) {
    return {
      code: "INVALID_ORDER_BOUNDS",
      message: `Expected lower bound "${after}" to sort strictly before upper bound "${before}".`,
    };
  }
  return null;
}

export function betweenOrderKeys(
  after: string | null,
  before: string | null,
): Result<string, DomainError> {
  const boundsError = validateOrderBounds(after, before);
  if (boundsError !== null) {
    return err(boundsError);
  }
  return ok(generateKeyBetween(after, before));
}

export function betweenOrderKeysN(
  after: string | null,
  before: string | null,
  count: number,
): Result<string[], DomainError> {
  if (!Number.isInteger(count) || count < 0) {
    return err({
      code: "VALIDATION_ERROR",
      message: `Expected non-negative integer key count, received ${String(count)}.`,
    });
  }
  const boundsError = validateOrderBounds(after, before);
  if (boundsError !== null) {
    return err(boundsError);
  }
  if (count === 0) {
    return ok([]);
  }
  return ok(generateNKeysBetween(after, before, count));
}

export function nextOrderForStatus(
  issues: Readonly<Record<IssueId, Issue>>,
  status: Status,
  excludeIds?: ReadonlySet<IssueId>,
): string {
  let maxOrder: string | null = null;
  for (const issue of Object.values(issues)) {
    if (issue === undefined || issue.status !== status) {
      continue;
    }
    if (excludeIds?.has(issue.id) === true) {
      continue;
    }
    if (maxOrder === null || compareOrderKeys(maxOrder, issue.order) < 0) {
      maxOrder = issue.order;
    }
  }
  return generateKeyBetween(maxOrder, null);
}
```

- [ ] **Step 5: Run tests, typecheck, lint, format, and open PR into `dev`**

Run:
```powershell
npm run format
npm run typecheck
npm run lint
npm run format:check
npm run test:coverage
npm run build
npm run size
```
Expected: All quality gates exit 0 with ≥ 95% coverage across `src/domain/*`.

Commit, push, open PR targeting `dev`, wait for CI checks, and squash-merge:
```powershell
git add package.json package-lock.json eslint.config.mjs src/lib/boundaries.test.ts src/domain docs/superpowers/plans/2027-01-01-m1-domain-and-store.md
git commit -m "feat(domain): add Result, branded IDs, core entities, and fractional ordering"
git push -u origin feat/m1-domain-primitives
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head feat/m1-domain-primitives --title "feat(domain): add Result, branded IDs, core entities, and fractional ordering" --body "## What`n- Add runtime packages (zod, immer, zustand, fractional-indexing) and M1 implementation plan`n- Scope branded-ID type assertions strictly to src/domain/ids.ts per Spec §12 and pin in boundaries.test.ts`n- Implement pure Result helpers, branded entity IDs & TRK-N key utilities, core domain types, and ASCII-ordered fractional indexing`n`n## How to test`n- npm run typecheck && npm run lint`n- npm run test:coverage`n- npm run build && npm run size"
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch
git checkout dev
git pull origin dev
```
Expected: PR merges cleanly into `dev` with all CI checks green.

---

### Task 2: Domain Zod Schemas & Cross-Entity Invariant Validation

**Branch:** `feat/m1-domain-schemas`

**Files:**
- Create: `src/domain/schemas.ts`
- Create: `src/domain/schemas.test.ts`

**Interfaces:**
- Consumes:
  - `brandIssueId`, `brandLabelId`, `brandMemberId`, `brandSprintId`, `isValidEntityIdToken`, `parseIssueKeyNumber`, `IssueId`, `LabelId`, `MemberId`, `SprintId` from `src/domain/ids.ts`
  - `isValidOrderKey` from `src/domain/fractional-order.ts`
  - `DomainError`, `err`, `ok`, `Result` from `src/domain/result.ts`
  - `DataState`, `Issue`, `ISSUE_TITLE_MAX_LENGTH`, `Label`, `LABEL_NAME_MAX_LENGTH`, `Member`, `MEMBER_NAME_MAX_LENGTH`, `PRIORITIES`, `Sprint`, `SPRINT_NAME_MAX_LENGTH`, `STATUSES` from `src/domain/types.ts`
- Produces:
  - `isValidLabelColorToken(value: string): boolean`
  - `issueIdSchema`, `labelIdSchema`, `memberIdSchema`, `sprintIdSchema`, `statusSchema`, `prioritySchema`, `orderKeySchema`, `issueKeySchema`, `labelColorSchema`
  - `issueSchema`, `labelSchema`, `memberSchema`, `sprintSchema`, `dataStateSchema`
  - `parseIssue(input: unknown): Result<Issue, DomainError>`
  - `parseLabel(input: unknown): Result<Label, DomainError>`
  - `parseMember(input: unknown): Result<Member, DomainError>`
  - `parseSprint(input: unknown): Result<Sprint, DomainError>`
  - `parseDataState(input: unknown): Result<DataState, DomainError>`

- [ ] **Step 1: Create branch `feat/m1-domain-schemas` from `dev` and write failing schema tests (Red)**

Run:
```powershell
git checkout dev
git pull origin dev
git checkout -b feat/m1-domain-schemas
```

Create `src/domain/schemas.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import {
  brandIssueId,
  brandLabelId,
  brandMemberId,
  brandSprintId,
} from "./ids.ts";
import {
  isValidLabelColorToken,
  parseDataState,
  parseIssue,
  parseLabel,
  parseMember,
  parseSprint,
} from "./schemas.ts";
import type { DataState } from "./types.ts";

function buildValidWorkspace(): DataState {
  const lblBug = brandLabelId("lbl-bug");
  const memMe = brandMemberId("me");
  const spr1 = brandSprintId("spr-1");
  const iss1 = brandIssueId("iss-1");

  return {
    labels: {
      [lblBug]: { id: lblBug, name: "Bug", color: "red" },
    },
    members: {
      [memMe]: { id: memMe, name: "Alex Rivera", avatarUrl: null },
    },
    sprints: {
      [spr1]: {
        id: spr1,
        name: "Sprint 1",
        startDate: 1_700_000_000_000,
        endDate: 1_701_209_600_000,
      },
    },
    issues: {
      [iss1]: {
        id: iss1,
        key: "TRK-1",
        title: "Keyboard navigation on issue rows",
        description: "Support **J/K** roving focus.",
        status: "todo",
        priority: "high",
        labelIds: [lblBug],
        assigneeId: memMe,
        sprintId: spr1,
        order: "a0",
        createdAt: 1_700_000_100_000,
        updatedAt: 1_700_000_200_000,
      },
    },
    nextIssueNumber: 2,
  };
}

describe("Domain Zod schemas & workspace invariants", () => {
  it("validates individual entities and returns branded domain objects", () => {
    const workspace = buildValidWorkspace();
    const issue = Object.values(workspace.issues)[0];
    const label = Object.values(workspace.labels)[0];
    const member = Object.values(workspace.members)[0];
    const sprint = Object.values(workspace.sprints)[0];

    expect(parseIssue(issue)).toEqual({ ok: true, value: issue });
    expect(parseLabel(label)).toEqual({ ok: true, value: label });
    expect(parseMember(member)).toEqual({ ok: true, value: member });
    expect(parseSprint(sprint)).toEqual({ ok: true, value: sprint });
    expect(parseDataState(workspace)).toEqual({ ok: true, value: workspace });
  });

  it("rejects invalid entity fields without throwing", () => {
    expect(isValidLabelColorToken("blue")).toBe(true);
    expect(isValidLabelColorToken("accent-blue")).toBe(true);
    expect(isValidLabelColorToken("BAD COLOR!")).toBe(false);

    const workspace = buildValidWorkspace();
    const baseIssue = Object.values(workspace.issues)[0];
    if (baseIssue === undefined) throw new Error("Missing fixture issue");

    expect(parseIssue({ ...baseIssue, title: "   " }).ok).toBe(false);
    expect(parseIssue({ ...baseIssue, title: "x".repeat(201) }).ok).toBe(false);
    expect(parseIssue({ ...baseIssue, key: "TRK-0" }).ok).toBe(false);
    expect(parseIssue({ ...baseIssue, order: "a00" }).ok).toBe(false);
    expect(
      parseIssue({
        ...baseIssue,
        createdAt: 2_000,
        updatedAt: 1_999,
      }).ok,
    ).toBe(false);
    expect(
      parseIssue({
        ...baseIssue,
        labelIds: [brandLabelId("lbl-1"), brandLabelId("lbl-1")],
      }).ok,
    ).toBe(false);

    expect(
      parseLabel({ id: "lbl-1", name: "Bug", color: "not valid css;" }).ok,
    ).toBe(false);
    expect(
      parseMember({ id: "mem-1", name: "", avatarUrl: null }).ok,
    ).toBe(false);
    expect(
      parseSprint({
        id: "spr-1",
        name: "Sprint 1",
        startDate: 5_000,
        endDate: 4_000,
      }).ok,
    ).toBe(false);
  });

  it("rejects mismatched record keys vs entity.id across issues, labels, members, and sprints", () => {
    const base = buildValidWorkspace();
    const issue = Object.values(base.issues)[0];
    const label = Object.values(base.labels)[0];
    const member = Object.values(base.members)[0];
    const sprint = Object.values(base.sprints)[0];
    if (!issue || !label || !member || !sprint) {
      throw new Error("Missing fixture entities");
    }

    const wrongIssueKey = parseDataState({
      ...base,
      issues: { [brandIssueId("iss-other")]: issue },
    });
    expect(wrongIssueKey.ok).toBe(false);
    if (!wrongIssueKey.ok) {
      expect(wrongIssueKey.error.path).toEqual(["issues", "iss-other", "id"]);
    }

    expect(
      parseDataState({
        ...base,
        labels: { [brandLabelId("lbl-other")]: label },
      }).ok,
    ).toBe(false);

    expect(
      parseDataState({
        ...base,
        members: { [brandMemberId("mem-other")]: member },
      }).ok,
    ).toBe(false);

    expect(
      parseDataState({
        ...base,
        sprints: { [brandSprintId("spr-other")]: sprint },
      }).ok,
    ).toBe(false);
  });

  it("rejects duplicate issue keys, stale nextIssueNumber, and dangling foreign-key references", () => {
    const base = buildValidWorkspace();
    const firstIssue = Object.values(base.issues)[0];
    if (!firstIssue) throw new Error("Missing fixture issue");

    const iss2 = brandIssueId("iss-2");
    const duplicateKeyResult = parseDataState({
      ...base,
      nextIssueNumber: 5,
      issues: {
        ...base.issues,
        [iss2]: { ...firstIssue, id: iss2, key: "TRK-1", order: "a1" },
      },
    });
    expect(duplicateKeyResult.ok).toBe(false);
    if (!duplicateKeyResult.ok) {
      expect(duplicateKeyResult.error.message).toMatch(/Duplicate issue key/i);
    }

    const staleCounterResult = parseDataState({
      ...base,
      nextIssueNumber: 1,
    });
    expect(staleCounterResult.ok).toBe(false);
    if (!staleCounterResult.ok) {
      expect(staleCounterResult.error.path).toEqual(["nextIssueNumber"]);
    }

    const danglingLabelResult = parseDataState({
      ...base,
      issues: {
        [firstIssue.id]: {
          ...firstIssue,
          labelIds: [brandLabelId("lbl-missing")],
        },
      },
    });
    expect(danglingLabelResult.ok).toBe(false);

    const danglingAssigneeResult = parseDataState({
      ...base,
      issues: {
        [firstIssue.id]: {
          ...firstIssue,
          assigneeId: brandMemberId("mem-missing"),
        },
      },
    });
    expect(danglingAssigneeResult.ok).toBe(false);

    const danglingSprintResult = parseDataState({
      ...base,
      issues: {
        [firstIssue.id]: {
          ...firstIssue,
          sprintId: brandSprintId("spr-missing"),
        },
      },
    });
    expect(danglingSprintResult.ok).toBe(false);
  });
});
```

Run:
```powershell
npx vitest run src/domain/schemas.test.ts
```
Expected: FAIL because `src/domain/schemas.ts` does not exist yet.

- [ ] **Step 2: Implement `src/domain/schemas.ts` (Green)**

Create `src/domain/schemas.ts`:
```ts
import { z } from "zod";

import { isValidOrderKey } from "./fractional-order.ts";
import {
  brandIssueId,
  brandLabelId,
  brandMemberId,
  brandSprintId,
  type IssueId,
  isValidEntityIdToken,
  type LabelId,
  type MemberId,
  parseIssueKeyNumber,
  type SprintId,
} from "./ids.ts";
import { type DomainError, err, ok, type Result } from "./result.ts";
import {
  type DataState,
  type Issue,
  ISSUE_TITLE_MAX_LENGTH,
  type Label,
  LABEL_NAME_MAX_LENGTH,
  type Member,
  MEMBER_NAME_MAX_LENGTH,
  PRIORITIES,
  type Sprint,
  SPRINT_NAME_MAX_LENGTH,
  STATUSES,
} from "./types.ts";

const LABEL_COLOR_TOKEN_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;

export function isValidLabelColorToken(value: string): boolean {
  return LABEL_COLOR_TOKEN_PATTERN.test(value);
}

export const issueIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid IssueId")
  .transform((val): IssueId => brandIssueId(val));

export const labelIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid LabelId")
  .transform((val): LabelId => brandLabelId(val));

export const memberIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid MemberId")
  .transform((val): MemberId => brandMemberId(val));

export const sprintIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid SprintId")
  .transform((val): SprintId => brandSprintId(val));

export const statusSchema = z.enum(STATUSES);
export const prioritySchema = z.enum(PRIORITIES);

export const orderKeySchema = z
  .string()
  .refine(isValidOrderKey, "Invalid fractional order key");

export const issueKeySchema = z
  .string()
  .refine((val) => parseIssueKeyNumber(val).ok, "Invalid issue key (expected TRK-<N>)");

export const labelColorSchema = z
  .string()
  .refine(
    isValidLabelColorToken,
    "Invalid label color token (expected lowercase token identifier)",
  );

const epochMsSchema = z.number().int().nonnegative();

export const labelSchema: z.ZodType<Label> = z.object({
  id: labelIdSchema,
  name: z
    .string()
    .trim()
    .min(1, "Label name cannot be empty")
    .max(LABEL_NAME_MAX_LENGTH),
  color: labelColorSchema,
});

export const memberSchema: z.ZodType<Member> = z.object({
  id: memberIdSchema,
  name: z
    .string()
    .trim()
    .min(1, "Member name cannot be empty")
    .max(MEMBER_NAME_MAX_LENGTH),
  avatarUrl: z.string().trim().min(1).max(500).nullable(),
});

export const sprintSchema: z.ZodType<Sprint> = z
  .object({
    id: sprintIdSchema,
    name: z
      .string()
      .trim()
      .min(1, "Sprint name cannot be empty")
      .max(SPRINT_NAME_MAX_LENGTH),
    startDate: epochMsSchema,
    endDate: epochMsSchema,
  })
  .superRefine((sprint, ctx) => {
    if (sprint.endDate < sprint.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "Sprint endDate must be greater than or equal to startDate.",
      });
    }
  });

export const issueSchema: z.ZodType<Issue> = z
  .object({
    id: issueIdSchema,
    key: issueKeySchema,
    title: z
      .string()
      .min(1, "Issue title cannot be empty")
      .max(ISSUE_TITLE_MAX_LENGTH)
      .refine((val) => val.trim().length > 0, "Issue title cannot be blank"),
    description: z.string(),
    status: statusSchema,
    priority: prioritySchema,
    labelIds: z.array(labelIdSchema),
    assigneeId: memberIdSchema.nullable(),
    sprintId: sprintIdSchema.nullable(),
    order: orderKeySchema,
    createdAt: epochMsSchema,
    updatedAt: epochMsSchema,
  })
  .superRefine((issue, ctx) => {
    if (issue.updatedAt < issue.createdAt) {
      ctx.addIssue({
        code: "custom",
        path: ["updatedAt"],
        message: "Issue updatedAt must be greater than or equal to createdAt.",
      });
    }
    const seenLabels = new Set<LabelId>();
    for (let index = 0; index < issue.labelIds.length; index += 1) {
      const labelId = issue.labelIds[index];
      if (labelId === undefined) continue;
      if (seenLabels.has(labelId)) {
        ctx.addIssue({
          code: "custom",
          path: ["labelIds", index],
          message: `Duplicate labelId "${labelId}" on issue "${issue.id}".`,
        });
      }
      seenLabels.add(labelId);
    }
  });

export const dataStateSchema: z.ZodType<DataState> = z
  .object({
    issues: z.record(issueIdSchema, issueSchema),
    labels: z.record(labelIdSchema, labelSchema),
    members: z.record(memberIdSchema, memberSchema),
    sprints: z.record(sprintIdSchema, sprintSchema),
    nextIssueNumber: z.number().int().min(1),
  })
  .superRefine((state, ctx) => {
    for (const [mapKey, label] of Object.entries(state.labels)) {
      if (label.id !== mapKey) {
        ctx.addIssue({
          code: "custom",
          path: ["labels", mapKey, "id"],
          message: `Label map key "${mapKey}" does not match label.id "${label.id}".`,
        });
      }
    }

    for (const [mapKey, member] of Object.entries(state.members)) {
      if (member.id !== mapKey) {
        ctx.addIssue({
          code: "custom",
          path: ["members", mapKey, "id"],
          message: `Member map key "${mapKey}" does not match member.id "${member.id}".`,
        });
      }
    }

    for (const [mapKey, sprint] of Object.entries(state.sprints)) {
      if (sprint.id !== mapKey) {
        ctx.addIssue({
          code: "custom",
          path: ["sprints", mapKey, "id"],
          message: `Sprint map key "${mapKey}" does not match sprint.id "${sprint.id}".`,
        });
      }
    }

    const seenKeys = new Set<string>();
    let maxIssueKeyNumber = 0;

    for (const [mapKey, issue] of Object.entries(state.issues)) {
      if (issue.id !== mapKey) {
        ctx.addIssue({
          code: "custom",
          path: ["issues", mapKey, "id"],
          message: `Issue map key "${mapKey}" does not match issue.id "${issue.id}".`,
        });
      }

      if (seenKeys.has(issue.key)) {
        ctx.addIssue({
          code: "custom",
          path: ["issues", mapKey, "key"],
          message: `Duplicate issue key "${issue.key}" in workspace.`,
        });
      }
      seenKeys.add(issue.key);

      const keyNumber = parseIssueKeyNumber(issue.key);
      if (keyNumber.ok && keyNumber.value > maxIssueKeyNumber) {
        maxIssueKeyNumber = keyNumber.value;
      }

      for (let i = 0; i < issue.labelIds.length; i += 1) {
        const labelId = issue.labelIds[i];
        if (labelId !== undefined && !Object.hasOwn(state.labels, labelId)) {
          ctx.addIssue({
            code: "custom",
            path: ["issues", mapKey, "labelIds", i],
            message: `Issue "${issue.key}" references missing label "${labelId}".`,
          });
        }
      }

      if (
        issue.assigneeId !== null &&
        !Object.hasOwn(state.members, issue.assigneeId)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["issues", mapKey, "assigneeId"],
          message: `Issue "${issue.key}" references missing member "${issue.assigneeId}".`,
        });
      }

      if (
        issue.sprintId !== null &&
        !Object.hasOwn(state.sprints, issue.sprintId)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["issues", mapKey, "sprintId"],
          message: `Issue "${issue.key}" references missing sprint "${issue.sprintId}".`,
        });
      }
    }

    if (state.nextIssueNumber <= maxIssueKeyNumber) {
      ctx.addIssue({
        code: "custom",
        path: ["nextIssueNumber"],
        message: `nextIssueNumber (${String(state.nextIssueNumber)}) must be greater than highest existing issue key TRK-${String(maxIssueKeyNumber)}.`,
      });
    }
  });

function parseWithSchema<T>(
  schema: z.ZodType<T>,
  input: unknown,
): Result<T, DomainError> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return ok(parsed.data);
  }
  const firstIssue = parsed.error.issues[0];
  const normalizedPath =
    firstIssue?.path.map((segment) =>
      typeof segment === "symbol" ? String(segment) : segment,
    ) ?? [];
  return err({
    code: "VALIDATION_ERROR",
    message: firstIssue?.message ?? "Schema validation failed.",
    path: normalizedPath,
  });
}

export function parseIssue(input: unknown): Result<Issue, DomainError> {
  return parseWithSchema(issueSchema, input);
}

export function parseLabel(input: unknown): Result<Label, DomainError> {
  return parseWithSchema(labelSchema, input);
}

export function parseMember(input: unknown): Result<Member, DomainError> {
  return parseWithSchema(memberSchema, input);
}

export function parseSprint(input: unknown): Result<Sprint, DomainError> {
  return parseWithSchema(sprintSchema, input);
}

export function parseDataState(input: unknown): Result<DataState, DomainError> {
  return parseWithSchema(dataStateSchema, input);
}
```

- [ ] **Step 3: Run tests, typecheck, lint, format, and open PR into `dev`**

Run:
```powershell
npm run format
npm run typecheck
npm run lint
npm run format:check
npm run test:coverage
npm run build
npm run size
```
Expected: All quality gates exit 0 with `src/domain/schemas.test.ts` passing and coverage thresholds exceeded.

Commit, push, open PR targeting `dev`, wait for CI checks, and squash-merge:
```powershell
git add src/domain/schemas.ts src/domain/schemas.test.ts
git commit -m "feat(domain): add Zod entity schemas and cross-entity workspace validation"
git push -u origin feat/m1-domain-schemas
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head feat/m1-domain-schemas --title "feat(domain): add Zod entity schemas and cross-entity workspace validation" --body "## What`n- Add Zod v4 schemas for branded IDs, Status, Priority, order keys, TRK-N keys, Label, Member, Sprint, Issue, and DataState`n- Enforce cross-entity invariants (record key matching, issue key uniqueness, nextIssueNumber monotonic floor, sprint date ordering, foreign-key references)`n- Expose non-throwing Result-returning parse* functions`n`n## How to test`n- npm run typecheck && npm run lint`n- npm run test:coverage"
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch
git checkout dev
git pull origin dev
```
Expected: PR merges cleanly into `dev` with all CI checks green.

---

### Task 3: Pure Domain Commands & Public `src/domain` Barrel

**Branch:** `feat/m1-domain-commands`

**Files:**
- Create: `src/domain/commands.ts`
- Create: `src/domain/commands.test.ts`
- Create: `src/domain/index.ts`

**Interfaces:**
- Consumes:
  - `betweenOrderKeysN`, `isValidOrderKey`, `nextOrderForStatus` from `src/domain/fractional-order.ts`
  - `formatIssueKey`, `isValidEntityIdToken`, `IssueId`, `LabelId`, `MemberId`, `SprintId` from `src/domain/ids.ts`
  - `isValidLabelColorToken`, `parseDataState` from `src/domain/schemas.ts`
  - `Command`, `DataState`, `Issue`, `ISSUE_TITLE_MAX_LENGTH`, `LABEL_NAME_MAX_LENGTH`, `Priority`, `Status`, `STATUS_LABELS` from `src/domain/types.ts`
- Produces:
  - Payload interfaces: `CreateIssuePayload`, `IssuePatch`, `UpdateIssuePayload`, `MoveIssuePayload`, `BulkUpdateIssuesPayload`, `BulkMoveIssuesPayload`, `DeleteIssuePayload`, `BulkDeleteIssuesPayload`, `CreateLabelPayload`, `ReplaceAllDataPayload`
  - Commands:
    - `createIssueCommand: Command<CreateIssuePayload>` (`type: "issue/create"`)
    - `updateIssueCommand: Command<UpdateIssuePayload>` (`type: "issue/update"`, `coalesceKey` returning `${id}:title` or `${id}:description` for single-field text edits)
    - `moveIssueCommand: Command<MoveIssuePayload>` (`type: "issue/move"`)
    - `bulkUpdateIssuesCommand: Command<BulkUpdateIssuesPayload>` (`type: "issue/bulkUpdate"`)
    - `bulkMoveIssuesCommand: Command<BulkMoveIssuesPayload>` (`type: "issue/bulkMove"`)
    - `deleteIssueCommand: Command<DeleteIssuePayload>` (`type: "issue/delete"`)
    - `bulkDeleteIssuesCommand: Command<BulkDeleteIssuesPayload>` (`type: "issue/bulkDelete"`)
    - `createLabelCommand: Command<CreateLabelPayload>` (`type: "label/create"`)
    - `replaceAllDataCommand: Command<ReplaceAllDataPayload>` (`type: "data/replaceAll"`, `resetsHistory: true`)
  - Public barrel `src/domain/index.ts` re-exporting all public domain modules

- [ ] **Step 1: Create branch `feat/m1-domain-commands` from `dev` and write failing command tests (Red)**

Run:
```powershell
git checkout dev
git pull origin dev
git checkout -b feat/m1-domain-commands
```

Create `src/domain/commands.test.ts`:
```ts
import { enablePatches, produceWithPatches } from "immer";
import { beforeAll, describe, expect, it } from "vitest";

import {
  brandIssueId,
  brandLabelId,
  brandMemberId,
  brandSprintId,
  bulkDeleteIssuesCommand,
  bulkMoveIssuesCommand,
  bulkUpdateIssuesCommand,
  type Command,
  compareOrderKeys,
  createEmptyDataState,
  createIssueCommand,
  createLabelCommand,
  type DataState,
  deleteIssueCommand,
  moveIssueCommand,
  parseDataState,
  replaceAllDataCommand,
  updateIssueCommand,
} from "./index.ts";

beforeAll(() => {
  enablePatches();
});

const LBL_BUG = brandLabelId("lbl-bug");
const LBL_UX = brandLabelId("lbl-ux");
const MEM_ME = brandMemberId("me");
const SPR_1 = brandSprintId("spr-1");
const ISS_1 = brandIssueId("iss-1");
const ISS_2 = brandIssueId("iss-2");
const ISS_3 = brandIssueId("iss-3");

function createSeededState(): DataState {
  const base = createEmptyDataState();
  base.labels[LBL_BUG] = { id: LBL_BUG, name: "Bug", color: "red" };
  base.labels[LBL_UX] = { id: LBL_UX, name: "UX", color: "violet" };
  base.members[MEM_ME] = { id: MEM_ME, name: "Alex Rivera", avatarUrl: null };
  base.sprints[SPR_1] = {
    id: SPR_1,
    name: "Sprint 1",
    startDate: 1_000,
    endDate: 9_000,
  };
  return base;
}

function runCmd<P>(state: DataState, cmd: Command<P>, payload: P) {
  const [next, patches, inversePatches] = produceWithPatches<
    DataState,
    DataState
  >(state, (draft) => {
    cmd.run(draft, payload);
  });
  expect(parseDataState(next).ok).toBe(true);
  return { next, patches, inversePatches };
}

describe("Pure domain commands", () => {
  it("creates issues with sequential TRK-N keys, default fields, and column-tail fractional ordering", () => {
    const s0 = createSeededState();
    expect(createIssueCommand.label({ id: ISS_1, title: "First", now: 100 }, s0)).toBe(
      "Create TRK-1",
    );

    const { next: s1, patches } = runCmd(s0, createIssueCommand, {
      id: ISS_1,
      title: "  First issue  ",
      labelIds: [LBL_BUG, LBL_BUG],
      assigneeId: MEM_ME,
      sprintId: SPR_1,
      now: 100,
    });
    expect(patches.length).toBeGreaterThan(0);
    expect(s1.nextIssueNumber).toBe(2);
    expect(s1.issues[ISS_1]).toEqual({
      id: ISS_1,
      key: "TRK-1",
      title: "First issue",
      description: "",
      status: "backlog",
      priority: "none",
      labelIds: [LBL_BUG],
      assigneeId: MEM_ME,
      sprintId: SPR_1,
      order: "a0",
      createdAt: 100,
      updatedAt: 100,
    });

    const { next: s2 } = runCmd(s1, createIssueCommand, {
      id: ISS_2,
      title: "Second issue",
      now: 200,
    });
    const first = s2.issues[ISS_1];
    const second = s2.issues[ISS_2];
    if (!first || !second) throw new Error("Missing created issues");
    expect(second.key).toBe("TRK-2");
    expect(compareOrderKeys(first.order, second.order)).toBe(-1);
  });

  it("no-ops createIssue on duplicate ID, blank/overlong title, invalid order, or dangling references", () => {
    const { next: s1 } = runCmd(createSeededState(), createIssueCommand, {
      id: ISS_1,
      title: "Valid",
      now: 100,
    });

    expect(
      runCmd(s1, createIssueCommand, { id: ISS_1, title: "Dup", now: 200 }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, { id: ISS_2, title: "   ", now: 200 }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, {
        id: ISS_2,
        title: "x".repeat(201),
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, {
        id: ISS_2,
        title: "Bad order",
        order: "a00",
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, {
        id: ISS_2,
        title: "Bad assignee",
        assigneeId: brandMemberId("ghost"),
        now: 200,
      }).patches,
    ).toHaveLength(0);
  });

  it("updates issue fields, exposes coalesceKey only for single text fields, relocates order on status change, and no-ops when unchanged", () => {
    let state = createSeededState();
    state = runCmd(state, createIssueCommand, {
      id: ISS_1,
      title: "Draft ",
      status: "todo",
      now: 100,
    }).next;
    state = runCmd(state, createIssueCommand, {
      id: ISS_2,
      title: "Already done",
      status: "done",
      now: 110,
    }).next;

    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { title: "Draft title" },
        now: 120,
      }),
    ).toBe(`${ISS_1}:title`);
    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { description: "Body" },
        now: 120,
      }),
    ).toBe(`${ISS_1}:description`);
    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { title: "Both", description: "Body" },
        now: 120,
      }),
    ).toBeUndefined();
    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { priority: "high" },
        now: 120,
      }),
    ).toBeUndefined();

    // Preserves trailing space during live typing while updating updatedAt
    const typed = runCmd(state, updateIssueCommand, {
      id: ISS_1,
      patch: { title: "Draft " },
      now: 130,
    });
    expect(typed.next.issues[ISS_1]?.title).toBe("Draft ");

    // Identical value must emit zero patches and keep updatedAt untouched
    const noopSame = runCmd(typed.next, updateIssueCommand, {
      id: ISS_1,
      patch: { title: "Draft ", status: "todo" },
      now: 999,
    });
    expect(noopSame.patches).toHaveLength(0);
    expect(noopSame.next.issues[ISS_1]?.updatedAt).toBe(130);

    // Changing status via issue/update assigns a fresh order after existing "done" items
    const movedViaUpdate = runCmd(typed.next, updateIssueCommand, {
      id: ISS_1,
      patch: {
        status: "done",
        priority: "urgent",
        labelIds: [LBL_UX],
        assigneeId: MEM_ME,
        sprintId: SPR_1,
        description: "Shipped",
      },
      now: 300,
    });
    const done1 = movedViaUpdate.next.issues[ISS_1];
    const done2 = movedViaUpdate.next.issues[ISS_2];
    if (!done1 || !done2) throw new Error("Missing updated issues");
    expect(done1.status).toBe("done");
    expect(compareOrderKeys(done2.order, done1.order)).toBe(-1);
    expect(updateIssueCommand.label({ id: ISS_1, patch: { priority: "low" }, now: 310 }, movedViaUpdate.next)).toBe(
      "Update TRK-1",
    );

    // Missing issue or invalid patch no-ops cleanly
    expect(
      runCmd(movedViaUpdate.next, updateIssueCommand, {
        id: brandIssueId("missing"),
        patch: { priority: "low" },
        now: 400,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(movedViaUpdate.next, updateIssueCommand, {
        id: ISS_1,
        patch: { title: "   " },
        now: 400,
      }).patches,
    ).toHaveLength(0);
  });

  it("moves single issues and bulk-updates / bulk-moves / deletes / bulk-deletes issues", () => {
    let state = createSeededState();
    for (const [id, title] of [
      [ISS_1, "One"],
      [ISS_2, "Two"],
      [ISS_3, "Three"],
    ] as const) {
      state = runCmd(state, createIssueCommand, {
        id,
        title,
        status: "todo",
        now: 100,
      }).next;
    }

    expect(
      moveIssueCommand.label(
        { id: ISS_1, status: "done", order: "a0", now: 200 },
        state,
      ),
    ).toBe("Move TRK-1 to Done");

    state = runCmd(state, moveIssueCommand, {
      id: ISS_1,
      status: "done",
      order: "a0",
      now: 200,
    }).next;
    expect(state.issues[ISS_1]?.status).toBe("done");

    // Moving to identical status + order is a pure no-op
    expect(
      runCmd(state, moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a0",
        now: 500,
      }).patches,
    ).toHaveLength(0);

    // Bulk update status + priority across ISS_2 and ISS_3
    const bulkUpdated = runCmd(state, bulkUpdateIssuesCommand, {
      ids: [ISS_2, ISS_3],
      patch: { status: "done", priority: "high" },
      now: 300,
    });
    expect(
      bulkUpdateIssuesCommand.label({
        ids: [ISS_2, ISS_3],
        patch: { priority: "high" },
        now: 300,
      }),
    ).toBe("Update 2 issues");
    const u1 = bulkUpdated.next.issues[ISS_1];
    const u2 = bulkUpdated.next.issues[ISS_2];
    const u3 = bulkUpdated.next.issues[ISS_3];
    if (!u1 || !u2 || !u3) throw new Error("Missing bulk-updated issues");
    expect(compareOrderKeys(u1.order, u2.order)).toBe(-1);
    expect(compareOrderKeys(u2.order, u3.order)).toBe(-1);

    // Bulk move ISS_2 and ISS_3 between null and u1.order in "done"
    const bulkMoved = runCmd(bulkUpdated.next, bulkMoveIssuesCommand, {
      ids: [ISS_2, ISS_3],
      status: "done",
      afterOrder: null,
      beforeOrder: u1.order,
      now: 400,
    });
    expect(
      bulkMoveIssuesCommand.label({
        ids: [ISS_2, ISS_3],
        status: "done",
        now: 400,
      }),
    ).toBe("Move 2 issues to Done");
    const m1 = bulkMoved.next.issues[ISS_1];
    const m2 = bulkMoved.next.issues[ISS_2];
    const m3 = bulkMoved.next.issues[ISS_3];
    if (!m1 || !m2 || !m3) throw new Error("Missing bulk-moved issues");
    expect(compareOrderKeys(m2.order, m3.order)).toBe(-1);
    expect(compareOrderKeys(m3.order, m1.order)).toBe(-1);

    // Invalid bounds in bulkMove no-ops safely
    expect(
      runCmd(bulkMoved.next, bulkMoveIssuesCommand, {
        ids: [ISS_2],
        status: "done",
        afterOrder: "a5",
        beforeOrder: "a0",
        now: 450,
      }).patches,
    ).toHaveLength(0);

    // Delete single issue and bulkDelete remaining issues
    expect(deleteIssueCommand.label({ id: ISS_1 }, bulkMoved.next)).toBe(
      "Delete TRK-1",
    );
    const afterSingleDelete = runCmd(bulkMoved.next, deleteIssueCommand, {
      id: ISS_1,
    }).next;
    expect(afterSingleDelete.issues[ISS_1]).toBeUndefined();

    expect(
      bulkDeleteIssuesCommand.label({ ids: [ISS_2, ISS_3] }),
    ).toBe("Delete 2 issues");
    const afterBulkDelete = runCmd(afterSingleDelete, bulkDeleteIssuesCommand, {
      ids: [ISS_2, ISS_3],
    }).next;
    expect(Object.keys(afterBulkDelete.issues)).toHaveLength(0);
  });

  it("creates unique labels and replaces workspace data with resetsHistory flag", () => {
    const s0 = createSeededState();
    const lblPerf = brandLabelId("lbl-perf");

    expect(
      createLabelCommand.label({
        id: lblPerf,
        name: "  Performance ",
        color: "teal",
      }),
    ).toBe("Create label Performance");

    const { next: s1 } = runCmd(s0, createLabelCommand, {
      id: lblPerf,
      name: "  Performance ",
      color: "teal",
    });
    expect(s1.labels[lblPerf]).toEqual({
      id: lblPerf,
      name: "Performance",
      color: "teal",
    });

    // Case-insensitive duplicate label name or duplicate ID no-ops
    expect(
      runCmd(s1, createLabelCommand, {
        id: brandLabelId("lbl-other"),
        name: "performance",
        color: "blue",
      }).patches,
    ).toHaveLength(0);

    // replaceAllDataCommand validates incoming data and marks resetsHistory: true
    expect(replaceAllDataCommand.resetsHistory).toBe(true);
    const fresh = createEmptyDataState();
    fresh.nextIssueNumber = 10;
    const replaced = runCmd(s1, replaceAllDataCommand, {
      data: fresh,
      reason: "Reset demo data",
    });
    expect(replaceAllDataCommand.label({ data: fresh, reason: "Reset demo data" })).toBe(
      "Reset demo data",
    );
    expect(replaced.next).toEqual(fresh);
  });
});
```

Run:
```powershell
npx vitest run src/domain/commands.test.ts
```
Expected: FAIL because `src/domain/commands.ts` and `src/domain/index.ts` do not exist yet.

- [ ] **Step 2: Implement `src/domain/commands.ts` and `src/domain/index.ts` (Green)**

Create `src/domain/commands.ts`:
```ts
import {
  betweenOrderKeysN,
  isValidOrderKey,
  nextOrderForStatus,
} from "./fractional-order.ts";
import {
  formatIssueKey,
  type IssueId,
  isValidEntityIdToken,
  type LabelId,
  type MemberId,
  type SprintId,
} from "./ids.ts";
import { isValidLabelColorToken, parseDataState } from "./schemas.ts";
import {
  type Command,
  type DataState,
  type Issue,
  ISSUE_TITLE_MAX_LENGTH,
  LABEL_NAME_MAX_LENGTH,
  type Priority,
  type Status,
  STATUS_LABELS,
} from "./types.ts";

export interface CreateIssuePayload {
  readonly id: IssueId;
  readonly title: string;
  readonly description?: string | undefined;
  readonly status?: Status | undefined;
  readonly priority?: Priority | undefined;
  readonly labelIds?: readonly LabelId[] | undefined;
  readonly assigneeId?: MemberId | null | undefined;
  readonly sprintId?: SprintId | null | undefined;
  readonly order?: string | undefined;
  readonly now: number;
}

export interface IssuePatch {
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly status?: Status | undefined;
  readonly priority?: Priority | undefined;
  readonly labelIds?: readonly LabelId[] | undefined;
  readonly assigneeId?: MemberId | null | undefined;
  readonly sprintId?: SprintId | null | undefined;
}

export interface UpdateIssuePayload {
  readonly id: IssueId;
  readonly patch: IssuePatch;
  readonly now: number;
}

export interface MoveIssuePayload {
  readonly id: IssueId;
  readonly status: Status;
  readonly order: string;
  readonly now: number;
}

export interface BulkUpdateIssuesPayload {
  readonly ids: readonly IssueId[];
  readonly patch: IssuePatch;
  readonly now: number;
}

export interface BulkMoveIssuesPayload {
  readonly ids: readonly IssueId[];
  readonly status: Status;
  readonly afterOrder?: string | null | undefined;
  readonly beforeOrder?: string | null | undefined;
  readonly now: number;
}

export interface DeleteIssuePayload {
  readonly id: IssueId;
}

export interface BulkDeleteIssuesPayload {
  readonly ids: readonly IssueId[];
}

export interface CreateLabelPayload {
  readonly id: LabelId;
  readonly name: string;
  readonly color: string;
}

export interface ReplaceAllDataPayload {
  readonly data: DataState;
  readonly reason?: string | undefined;
}

function pluralizeIssues(count: number): string {
  return `${String(count)} ${count === 1 ? "issue" : "issues"}`;
}

function deduplicateLabelIds(labelIds: readonly LabelId[]): LabelId[] {
  const seen = new Set<LabelId>();
  const result: LabelId[] = [];
  for (const id of labelIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

function areLabelArraysEqual(
  left: readonly LabelId[],
  right: readonly LabelId[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
      return false;
    }
  }
  return true;
}

function hasValidReferences(
  state: Readonly<DataState>,
  refs: {
    readonly labelIds?: readonly LabelId[] | undefined;
    readonly assigneeId?: MemberId | null | undefined;
    readonly sprintId?: SprintId | null | undefined;
  },
): boolean {
  if (refs.labelIds !== undefined) {
    for (const labelId of refs.labelIds) {
      if (!Object.hasOwn(state.labels, labelId)) {
        return false;
      }
    }
  }
  if (
    refs.assigneeId !== undefined &&
    refs.assigneeId !== null &&
    !Object.hasOwn(state.members, refs.assigneeId)
  ) {
    return false;
  }
  if (
    refs.sprintId !== undefined &&
    refs.sprintId !== null &&
    !Object.hasOwn(state.sprints, refs.sprintId)
  ) {
    return false;
  }
  return true;
}

function isValidLiveTitle(title: string): boolean {
  return title.trim().length > 0 && title.length <= ISSUE_TITLE_MAX_LENGTH;
}

function isValidEpochMs(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function applyIssueFields(
  issue: Issue,
  patch: IssuePatch,
  nextOrderOnStatusChange: string | undefined,
  now: number,
): boolean {
  if (now < issue.createdAt) {
    return false;
  }

  let changed = false;

  if (patch.title !== undefined && patch.title !== issue.title) {
    issue.title = patch.title;
    changed = true;
  }
  if (patch.description !== undefined && patch.description !== issue.description) {
    issue.description = patch.description;
    changed = true;
  }
  if (patch.priority !== undefined && patch.priority !== issue.priority) {
    issue.priority = patch.priority;
    changed = true;
  }
  if (patch.assigneeId !== undefined && patch.assigneeId !== issue.assigneeId) {
    issue.assigneeId = patch.assigneeId;
    changed = true;
  }
  if (patch.sprintId !== undefined && patch.sprintId !== issue.sprintId) {
    issue.sprintId = patch.sprintId;
    changed = true;
  }
  if (patch.labelIds !== undefined) {
    const deduped = deduplicateLabelIds(patch.labelIds);
    if (!areLabelArraysEqual(issue.labelIds, deduped)) {
      issue.labelIds = deduped;
      changed = true;
    }
  }
  if (patch.status !== undefined && patch.status !== issue.status) {
    issue.status = patch.status;
    if (nextOrderOnStatusChange !== undefined) {
      issue.order = nextOrderOnStatusChange;
    }
    changed = true;
  }

  if (changed) {
    issue.updatedAt = now;
  }
  return changed;
}

export const createIssueCommand: Command<CreateIssuePayload> = {
  type: "issue/create",
  label: (_payload, state) =>
    state !== undefined
      ? `Create ${formatIssueKey(state.nextIssueNumber)}`
      : "Create issue",
  run: (draft, payload) => {
    if (
      !isValidEntityIdToken(payload.id) ||
      Object.hasOwn(draft.issues, payload.id) ||
      !isValidEpochMs(payload.now)
    ) {
      return;
    }

    const trimmedTitle = payload.title.trim();
    if (
      trimmedTitle.length === 0 ||
      trimmedTitle.length > ISSUE_TITLE_MAX_LENGTH
    ) {
      return;
    }

    if (!hasValidReferences(draft, payload)) {
      return;
    }

    const status: Status = payload.status ?? "backlog";
    let order: string;
    if (payload.order !== undefined) {
      if (!isValidOrderKey(payload.order)) {
        return;
      }
      order = payload.order;
    } else {
      order = nextOrderForStatus(draft.issues, status);
    }

    const key = formatIssueKey(draft.nextIssueNumber);
    draft.nextIssueNumber += 1;

    draft.issues[payload.id] = {
      id: payload.id,
      key,
      title: trimmedTitle,
      description: payload.description ?? "",
      status,
      priority: payload.priority ?? "none",
      labelIds: deduplicateLabelIds(payload.labelIds ?? []),
      assigneeId: payload.assigneeId ?? null,
      sprintId: payload.sprintId ?? null,
      order,
      createdAt: payload.now,
      updatedAt: payload.now,
    };
  },
};

const ISSUE_PATCH_KEYS: readonly (keyof IssuePatch)[] = [
  "title",
  "description",
  "status",
  "priority",
  "labelIds",
  "assigneeId",
  "sprintId",
];

export const updateIssueCommand: Command<UpdateIssuePayload> = {
  type: "issue/update",
  label: (payload, state) =>
    `Update ${state?.issues[payload.id]?.key ?? payload.id}`,
  coalesceKey: (payload) => {
    const definedKeys = ISSUE_PATCH_KEYS.filter(
      (key) => payload.patch[key] !== undefined,
    );

    if (definedKeys.length !== 1) {
      return undefined;
    }
    const soleKey = definedKeys[0];
    if (soleKey === "title" || soleKey === "description") {
      return `${payload.id}:${soleKey}`;
    }
    return undefined;
  },
  run: (draft, payload) => {
    const issue = draft.issues[payload.id];
    if (issue === undefined || !isValidEpochMs(payload.now)) {
      return;
    }
    if (
      payload.patch.title !== undefined &&
      !isValidLiveTitle(payload.patch.title)
    ) {
      return;
    }
    if (!hasValidReferences(draft, payload.patch)) {
      return;
    }

    const nextOrder =
      payload.patch.status !== undefined && payload.patch.status !== issue.status
        ? nextOrderForStatus(draft.issues, payload.patch.status, new Set([issue.id]))
        : undefined;

    applyIssueFields(issue, payload.patch, nextOrder, payload.now);
  },
};

export const moveIssueCommand: Command<MoveIssuePayload> = {
  type: "issue/move",
  label: (payload, state) =>
    `Move ${state?.issues[payload.id]?.key ?? payload.id} to ${STATUS_LABELS[payload.status]}`,
  run: (draft, payload) => {
    const issue = draft.issues[payload.id];
    if (
      issue === undefined ||
      !isValidOrderKey(payload.order) ||
      !isValidEpochMs(payload.now) ||
      payload.now < issue.createdAt
    ) {
      return;
    }
    if (issue.status === payload.status && issue.order === payload.order) {
      return;
    }
    issue.status = payload.status;
    issue.order = payload.order;
    issue.updatedAt = payload.now;
  },
};

export const bulkUpdateIssuesCommand: Command<BulkUpdateIssuesPayload> = {
  type: "issue/bulkUpdate",
  label: (payload) => `Update ${pluralizeIssues(payload.ids.length)}`,
  run: (draft, payload) => {
    if (payload.ids.length === 0 || !isValidEpochMs(payload.now)) {
      return;
    }
    if (
      payload.patch.title !== undefined &&
      !isValidLiveTitle(payload.patch.title)
    ) {
      return;
    }
    if (!hasValidReferences(draft, payload.patch)) {
      return;
    }

    const uniqueTargets: Issue[] = [];
    const seen = new Set<IssueId>();
    for (const id of payload.ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const found = draft.issues[id];
      if (found !== undefined && payload.now >= found.createdAt) {
        uniqueTargets.push(found);
      }
    }
    if (uniqueTargets.length === 0) {
      return;
    }

    let statusOrders: string[] = [];
    let statusOrderIndex = 0;
    if (payload.patch.status !== undefined) {
      const targetStatus = payload.patch.status;
      const movingIssues = uniqueTargets.filter(
        (iss) => iss.status !== targetStatus,
      );
      if (movingIssues.length > 0) {
        const movingSet = new Set(movingIssues.map((iss) => iss.id));
        const firstTailKey = nextOrderForStatus(
          draft.issues,
          targetStatus,
          movingSet,
        );
        const restResult = betweenOrderKeysN(
          firstTailKey,
          null,
          movingIssues.length - 1,
        );
        if (!restResult.ok) {
          return;
        }
        statusOrders = [firstTailKey, ...restResult.value];
      }
    }

    for (const issue of uniqueTargets) {
      const needsNewOrder =
        payload.patch.status !== undefined &&
        payload.patch.status !== issue.status;
      const assignedOrder = needsNewOrder
        ? statusOrders[statusOrderIndex]
        : undefined;
      if (needsNewOrder) {
        statusOrderIndex += 1;
      }
      applyIssueFields(issue, payload.patch, assignedOrder, payload.now);
    }
  },
};

export const bulkMoveIssuesCommand: Command<BulkMoveIssuesPayload> = {
  type: "issue/bulkMove",
  label: (payload) =>
    `Move ${pluralizeIssues(payload.ids.length)} to ${STATUS_LABELS[payload.status]}`,
  run: (draft, payload) => {
    if (payload.ids.length === 0 || !isValidEpochMs(payload.now)) {
      return;
    }

    const targets: Issue[] = [];
    const targetSet = new Set<IssueId>();
    for (const id of payload.ids) {
      if (targetSet.has(id)) continue;
      const issue = draft.issues[id];
      if (issue !== undefined && payload.now >= issue.createdAt) {
        targetSet.add(id);
        targets.push(issue);
      }
    }
    if (targets.length === 0) {
      return;
    }

    let generatedOrders: string[];
    if (payload.afterOrder === undefined && payload.beforeOrder === undefined) {
      const firstTail = nextOrderForStatus(
        draft.issues,
        payload.status,
        targetSet,
      );
      const rest = betweenOrderKeysN(firstTail, null, targets.length - 1);
      if (!rest.ok) {
        return;
      }
      generatedOrders = [firstTail, ...rest.value];
    } else {
      const batchResult = betweenOrderKeysN(
        payload.afterOrder ?? null,
        payload.beforeOrder ?? null,
        targets.length,
      );
      if (!batchResult.ok) {
        return;
      }
      generatedOrders = batchResult.value;
    }

    for (let i = 0; i < targets.length; i += 1) {
      const issue = targets[i];
      const nextOrder = generatedOrders[i];
      if (issue === undefined || nextOrder === undefined) continue;
      if (issue.status !== payload.status || issue.order !== nextOrder) {
        issue.status = payload.status;
        issue.order = nextOrder;
        issue.updatedAt = payload.now;
      }
    }
  },
};

export const deleteIssueCommand: Command<DeleteIssuePayload> = {
  type: "issue/delete",
  label: (payload, state) =>
    `Delete ${state?.issues[payload.id]?.key ?? payload.id}`,
  run: (draft, payload) => {
    if (!Object.hasOwn(draft.issues, payload.id)) {
      return;
    }
    Reflect.deleteProperty(draft.issues, payload.id);
  },
};

export const bulkDeleteIssuesCommand: Command<BulkDeleteIssuesPayload> = {
  type: "issue/bulkDelete",
  label: (payload) => `Delete ${pluralizeIssues(payload.ids.length)}`,
  run: (draft, payload) => {
    for (const id of payload.ids) {
      if (Object.hasOwn(draft.issues, id)) {
        Reflect.deleteProperty(draft.issues, id);
      }
    }
  },
};

export const createLabelCommand: Command<CreateLabelPayload> = {
  type: "label/create",
  label: (payload) => `Create label ${payload.name.trim()}`,
  run: (draft, payload) => {
    const trimmedName = payload.name.trim();
    if (
      !isValidEntityIdToken(payload.id) ||
      Object.hasOwn(draft.labels, payload.id) ||
      trimmedName.length === 0 ||
      trimmedName.length > LABEL_NAME_MAX_LENGTH ||
      !isValidLabelColorToken(payload.color)
    ) {
      return;
    }

    const lowerName = trimmedName.toLowerCase();
    for (const existing of Object.values(draft.labels)) {
      if (
        existing !== undefined &&
        existing.name.toLowerCase() === lowerName
      ) {
        return;
      }
    }

    draft.labels[payload.id] = {
      id: payload.id,
      name: trimmedName,
      color: payload.color,
    };
  },
};

export const replaceAllDataCommand: Command<ReplaceAllDataPayload> = {
  type: "data/replaceAll",
  resetsHistory: true,
  label: (payload) => payload.reason ?? "Replace workspace data",
  run: (draft, payload) => {
    const validated = parseDataState(payload.data);
    if (!validated.ok) {
      return;
    }
    const next = structuredClone(validated.value);
    draft.issues = next.issues;
    draft.labels = next.labels;
    draft.members = next.members;
    draft.sprints = next.sprints;
    draft.nextIssueNumber = next.nextIssueNumber;
  },
};
```

Create `src/domain/index.ts`:
```ts
export {
  type BulkDeleteIssuesPayload,
  bulkDeleteIssuesCommand,
  type BulkMoveIssuesPayload,
  bulkMoveIssuesCommand,
  type BulkUpdateIssuesPayload,
  bulkUpdateIssuesCommand,
  createIssueCommand,
  type CreateIssuePayload,
  createLabelCommand,
  type CreateLabelPayload,
  deleteIssueCommand,
  type DeleteIssuePayload,
  type IssuePatch,
  moveIssueCommand,
  type MoveIssuePayload,
  replaceAllDataCommand,
  type ReplaceAllDataPayload,
  updateIssueCommand,
  type UpdateIssuePayload,
} from "./commands.ts";
export {
  betweenOrderKeys,
  betweenOrderKeysN,
  compareOrderKeys,
  initialOrderKey,
  isValidOrderKey,
  nextOrderForStatus,
} from "./fractional-order.ts";
export {
  brandIssueId,
  brandLabelId,
  brandMemberId,
  brandSprintId,
  formatIssueKey,
  ISSUE_KEY_PREFIX,
  type IssueId,
  isValidEntityIdToken,
  type LabelId,
  type MemberId,
  parseIssueId,
  parseIssueKeyNumber,
  parseLabelId,
  parseMemberId,
  parseSprintId,
  type SprintId,
} from "./ids.ts";
export {
  andThenResult,
  type DomainError,
  type DomainErrorCode,
  err,
  mapResult,
  ok,
  type Result,
  unwrapOr,
} from "./result.ts";
export {
  dataStateSchema,
  issueIdSchema,
  issueKeySchema,
  issueSchema,
  isValidLabelColorToken,
  labelColorSchema,
  labelIdSchema,
  labelSchema,
  memberIdSchema,
  memberSchema,
  orderKeySchema,
  parseDataState,
  parseIssue,
  parseLabel,
  parseMember,
  parseSprint,
  prioritySchema,
  sprintIdSchema,
  sprintSchema,
  statusSchema,
} from "./schemas.ts";
export {
  type Command,
  createEmptyDataState,
  CURRENT_SPRINT_ALIAS,
  CURRENT_USER_ALIAS,
  type DataState,
  findCurrentSprint,
  type Issue,
  ISSUE_TITLE_MAX_LENGTH,
  type Label,
  LABEL_COLOR_TOKENS,
  LABEL_NAME_MAX_LENGTH,
  type LabelColorToken,
  type Member,
  MEMBER_NAME_MAX_LENGTH,
  PRIORITIES,
  type Priority,
  PRIORITY_LABELS,
  type Sprint,
  SPRINT_NAME_MAX_LENGTH,
  STATUSES,
  type Status,
  STATUS_LABELS,
  UNASSIGNED_ALIAS,
} from "./types.ts";
```

- [ ] **Step 3: Run tests, typecheck, lint, format, and open PR into `dev`**

Run:
```powershell
npm run format
npm run typecheck
npm run lint
npm run format:check
npm run test:coverage
npm run build
npm run size
```
Expected: All checks exit 0 with ≥ 95% coverage across `src/domain/`.

Commit, push, open PR targeting `dev`, wait for CI checks, and squash-merge:
```powershell
git add src/domain/commands.ts src/domain/commands.test.ts src/domain/index.ts
git commit -m "feat(domain): implement pure v1 workspace commands and domain barrel"
git push -u origin feat/m1-domain-commands
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head feat/m1-domain-commands --title "feat(domain): implement pure v1 workspace commands and domain barrel" --body "## What`n- Implement all 9 v1 pure domain commands (issue/create, issue/update, issue/move, issue/bulkUpdate, issue/bulkMove, issue/delete, issue/bulkDelete, label/create, data/replaceAll)`n- Enforce State Preservation Invariant (every command preserves parseDataState validity), column-tail order assignment on status changes, text coalesceKey generation, and no-op safety`n- Expose clean public barrel at src/domain/index.ts`n`n## How to test`n- npm run typecheck && npm run lint`n- npm run test:coverage"
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch
git checkout dev
git pull origin dev
```
Expected: PR merges cleanly into `dev` with all CI checks green.

---

### Task 4: Zustand + Immer Patch Undo/Redo Store, Ephemeral UI Store & Milestone `v0.2.0` Release

**Branch:** `feat/m1-zustand-patch-store`

**Files:**
- Delete: `src/store/.gitkeep`
- Create: `src/store/history.ts`
- Create: `src/store/history.test.ts`
- Create: `src/store/data-store.ts`
- Create: `src/store/data-store.test.ts`
- Create: `src/store/ui-store.ts`
- Create: `src/store/ui-store.test.ts`
- Create: `src/store/index.ts`
- Modify: `src/app/App.tsx`
- Modify: `src/app/App.test.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: `src/domain/index.ts` (`Command`, `DataState`, `DomainError`, `Issue`, `IssueId`, `LabelId`, `Result`, `createEmptyDataState`, `parseDataState`, `parseIssueId`, `parseLabelId`, etc.)
- Produces:
  - `HISTORY_LIMIT` (`100`), `COALESCE_WINDOW_MS` (`1000`), `HistoryEntry`, `HistoryStacks`, `StoreChangeEvent`, `createEmptyHistory()`, `extractChangeEvent(prevData, nextData, patches, isFullReplace)`, `pushHistoryEntry(history, entry, allowCoalesce)`, `pruneConflictingHistory(history, remoteIssueIds)` in `src/store/history.ts`
  - `StoreStatus` (`"loading" | "ready" | "memory-only" | "error"`), `LastMutationSummary`, `RemoteChangesPayload`, `StoreChangeListener`, `StoreState`, `CreateDataStoreOptions`, `DataStoreApi`, `createDataStore(options?)`, `dataStore`, `useDataStore(selector)` in `src/store/data-store.ts`
  - `Theme` (`"dark" | "light"`), `UiStoreState`, `CreateUiStoreOptions`, `UiStoreApi`, `createUiStore(options?)`, `uiStore`, `useUiStore(selector)` in `src/store/ui-store.ts`
  - Public barrel `src/store/index.ts`

- [ ] **Step 1: Create branch `feat/m1-zustand-patch-store` from `dev`, remove `src/store/.gitkeep`, and write failing tests for `history`, `data-store`, and `ui-store` (Red)**

Run:
```powershell
git checkout dev
git pull origin dev
git checkout -b feat/m1-zustand-patch-store
Remove-Item src/store/.gitkeep
```

Create `src/store/history.test.ts`:
```ts
import { enablePatches, produceWithPatches } from "immer";
import { beforeAll, describe, expect, it } from "vitest";

import {
  brandIssueId,
  brandLabelId,
  createEmptyDataState,
  createIssueCommand,
  createLabelCommand,
  type DataState,
  deleteIssueCommand,
  updateIssueCommand,
} from "../domain/index.ts";
import {
  COALESCE_WINDOW_MS,
  createEmptyHistory,
  extractChangeEvent,
  HISTORY_LIMIT,
  type HistoryEntry,
  pruneConflictingHistory,
  pushHistoryEntry,
} from "./history.ts";

beforeAll(() => {
  enablePatches();
});

const ISS_1 = brandIssueId("iss-1");
const ISS_2 = brandIssueId("iss-2");
const LBL_1 = brandLabelId("lbl-1");
const LBL_2 = brandLabelId("lbl-2");

describe("Patch history & change extraction", () => {
  it("classifies nested array removals (removing one label from issue.labelIds) as changedIssueIds, never deletedIssueIds", () => {
    const state = createEmptyDataState();
    createLabelCommand.run(state, { id: LBL_1, name: "Bug", color: "red" });
    createLabelCommand.run(state, { id: LBL_2, name: "UX", color: "blue" });
    createIssueCommand.run(state, {
      id: ISS_1,
      title: "Test label removal",
      labelIds: [LBL_1, LBL_2],
      now: 100,
    });

    const [afterLabelRemoved, removeLabelPatches] = produceWithPatches<
      DataState,
      DataState
    >(state, (draft) => {
      updateIssueCommand.run(draft, {
        id: ISS_1,
        patch: { labelIds: [LBL_1] },
        now: 200,
      });
    });

    const labelRemovalEvent = extractChangeEvent(
      state,
      afterLabelRemoved,
      removeLabelPatches,
      false,
    );
    expect(labelRemovalEvent).toEqual({
      changedIssueIds: [ISS_1],
      deletedIssueIds: [],
      changedLabelIds: [],
      deletedLabelIds: [],
      isFullReplace: false,
    });

    const [afterIssueDeleted, deletePatches] = produceWithPatches<
      DataState,
      DataState
    >(afterLabelRemoved, (draft) => {
      deleteIssueCommand.run(draft, { id: ISS_1 });
    });
    const deleteEvent = extractChangeEvent(
      afterLabelRemoved,
      afterIssueDeleted,
      deletePatches,
      false,
    );
    expect(deleteEvent.changedIssueIds).toEqual([]);
    expect(deleteEvent.deletedIssueIds).toEqual([ISS_1]);
  });

  it("enforces the 100-entry cap, merges coalesced entries in reverse inversePatch order, and prunes remote conflicts", () => {
    let history = createEmptyHistory();

    for (let i = 0; i < HISTORY_LIMIT + 15; i += 1) {
      const entry: HistoryEntry = {
        label: `Edit ${String(i)}`,
        patches: [{ op: "replace", path: ["nextIssueNumber"], value: i + 2 }],
        inversePatches: [
          { op: "replace", path: ["nextIssueNumber"], value: i + 1 },
        ],
        issueIds: i % 2 === 0 ? [ISS_1] : [ISS_2],
        timestamp: i * 2_000,
      };
      history = pushHistoryEntry(history, entry, false);
    }

    expect(history.past).toHaveLength(HISTORY_LIMIT);
    expect(history.past[0]?.label).toBe("Edit 15");

    // Coalescing reverses inversePatches order
    let coalesced = createEmptyHistory();
    coalesced = pushHistoryEntry(
      coalesced,
      {
        label: "Update TRK-1",
        patches: [{ op: "replace", path: ["issues", ISS_1, "title"], value: "AB" }],
        inversePatches: [
          { op: "replace", path: ["issues", ISS_1, "title"], value: "A" },
        ],
        issueIds: [ISS_1],
        timestamp: 1_000,
        coalesceKey: `${ISS_1}:title`,
      },
      true,
    );
    coalesced = pushHistoryEntry(
      coalesced,
      {
        label: "Update TRK-1",
        patches: [{ op: "replace", path: ["issues", ISS_1, "title"], value: "ABC" }],
        inversePatches: [
          { op: "replace", path: ["issues", ISS_1, "title"], value: "AB" },
        ],
        issueIds: [ISS_1],
        timestamp: 1_000 + COALESCE_WINDOW_MS,
        coalesceKey: `${ISS_1}:title`,
      },
      true,
    );
    expect(coalesced.past).toHaveLength(1);
    expect(coalesced.past[0]?.patches).toHaveLength(2);
    expect(coalesced.past[0]?.inversePatches[0]?.value).toBe("AB");
    expect(coalesced.past[0]?.inversePatches[1]?.value).toBe("A");

    // Remote conflict pruning drops ISS_1 entries from both past and future while keeping ISS_2
    const withFuture = {
      past: [
        {
          label: "Keep ISS_2",
          patches: [],
          inversePatches: [],
          issueIds: [ISS_2],
          timestamp: 10,
        },
        {
          label: "Drop batch touching ISS_1",
          patches: [],
          inversePatches: [],
          issueIds: [ISS_2, ISS_1],
          timestamp: 20,
        },
      ],
      future: [
        {
          label: "Drop future ISS_1",
          patches: [],
          inversePatches: [],
          issueIds: [ISS_1],
          timestamp: 30,
        },
      ],
    };

    const pruned = pruneConflictingHistory(withFuture, new Set([ISS_1]));
    expect(pruned.past.map((e) => e.label)).toEqual(["Keep ISS_2"]);
    expect(pruned.future).toHaveLength(0);
  });
});
```

Create `src/store/data-store.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import {
  brandIssueId,
  brandLabelId,
  bulkMoveIssuesCommand,
  createEmptyDataState,
  createIssueCommand,
  createLabelCommand,
  deleteIssueCommand,
  moveIssueCommand,
  parseDataState,
  replaceAllDataCommand,
  updateIssueCommand,
} from "../domain/index.ts";
import { createDataStore } from "./data-store.ts";
import type { StoreChangeEvent } from "./history.ts";

const ISS_1 = brandIssueId("iss-1");
const ISS_2 = brandIssueId("iss-2");
const ISS_3 = brandIssueId("iss-3");
const LBL_BUG = brandLabelId("lbl-bug");

describe("Zustand + Immer patch dataStore", () => {
  it("dispatches commands, emits change events, undoes and redoes mutations, and ignores no-ops", () => {
    let now = 1_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });
    const events: StoreChangeEvent[] = [];
    const unsubscribe = store.getState().subscribeToChanges((ev) => {
      events.push(ev);
    });

    expect(
      store.getState().dispatch(createLabelCommand, {
        id: LBL_BUG,
        name: "Bug",
        color: "red",
      }),
    ).toBe(true);

    expect(
      store.getState().dispatch(createIssueCommand, {
        id: ISS_1,
        title: "Implement undo/redo",
        labelIds: [LBL_BUG],
        now,
      }),
    ).toBe(true);

    now = 1_500;
    expect(
      store.getState().dispatch(moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a0",
        now,
      }),
    ).toBe(true);
    expect(store.getState().lastMutation?.label).toBe("Move TRK-1 to Done");

    // No-op move emits nothing and pushes nothing
    const pastBeforeNoop = store.getState().history.past.length;
    const eventsBeforeNoop = events.length;
    expect(
      store.getState().dispatch(moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a0",
        now: 2_000,
      }),
    ).toBe(false);
    expect(store.getState().history.past).toHaveLength(pastBeforeNoop);
    expect(events).toHaveLength(eventsBeforeNoop);

    // Undo move -> backlog
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]?.status).toBe("backlog");
    expect(store.getState().history.future).toHaveLength(1);

    // Undo create -> deletedIssueIds emitted
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]).toBeUndefined();
    expect(events.at(-1)?.deletedIssueIds).toEqual([ISS_1]);

    // Redo create & redo move
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]?.status).toBe("done");
    expect(store.getState().redo()).toBe(false);

    unsubscribe();
    expect(parseDataState(store.getState().data).ok).toBe(true);
  });

  it("coalesces rapid text updates within 1000 ms, unwinds cleanly on single undo, and ends coalescing on blur (endCoalesce)", () => {
    let now = 5_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });

    store.getState().dispatch(createIssueCommand, {
      id: ISS_1,
      title: "A",
      now,
    });

    // 3 keystrokes within 1000 ms merge into 1 history entry
    now = 5_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "AB" },
      now,
    });
    now = 5_600;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABC" },
      now,
    });
    now = 6_100;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABCD" },
      now,
    });

    expect(store.getState().history.past).toHaveLength(2); // create + 1 coalesced edit

    // Single undo restores exact pre-burst title ("A") and updatedAt (5000)
    store.getState().undo();
    expect(store.getState().data.issues[ISS_1]?.title).toBe("A");
    expect(store.getState().data.issues[ISS_1]?.updatedAt).toBe(5_000);

    // Single redo restores final post-burst title ("ABCD") and updatedAt (6100)
    store.getState().redo();
    expect(store.getState().data.issues[ISS_1]?.title).toBe("ABCD");
    expect(store.getState().data.issues[ISS_1]?.updatedAt).toBe(6_100);

    // Blur (endCoalesce) forces next keystroke even 100 ms later onto a separate entry
    now = 6_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABCDE" },
      now,
    });
    store.getState().endCoalesce();
    now = 6_300;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABCDEF" },
      now,
    });

    store.getState().undo();
    expect(store.getState().data.issues[ISS_1]?.title).toBe("ABCDE");
  });

  it("clears history on data/replaceAll, validates hydrate, and applies remote tab changes silently while pruning conflicting history", () => {
    let now = 1_000;
    const store = createDataStore({ clock: () => now });
    expect(store.getState().status).toBe("loading");

    const seed = createEmptyDataState();
    createIssueCommand.run(seed, { id: ISS_1, title: "First", now: 100 });
    createIssueCommand.run(seed, { id: ISS_2, title: "Second", now: 200 });

    const events: StoreChangeEvent[] = [];
    store.getState().subscribeToChanges((ev) => {
      events.push(ev);
    });

    expect(store.getState().hydrate(seed, "ready")).toEqual({
      ok: true,
      value: undefined,
    });
    expect(store.getState().status).toBe("ready");
    expect(events).toHaveLength(0);

    // Local edits to ISS_1 and ISS_2
    now = 1_100;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { priority: "high" },
      now,
    });
    now = 1_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_2,
      patch: { priority: "low" },
      now,
    });
    expect(store.getState().history.past).toHaveLength(2);

    // Sibling tab modifies ISS_1 and creates ISS_3 while deleting nothing
    const eventsBeforeRemote = events.length;
    const remoteIss1 = store.getState().data.issues[ISS_1];
    if (!remoteIss1) throw new Error("Missing ISS_1");
    store.getState().applyRemoteChanges({
      upsertedIssues: [
        { ...remoteIss1, title: "Edited in Tab B", updatedAt: 2_000 },
        {
          id: ISS_3,
          key: "TRK-3",
          title: "Created in Tab B",
          description: "",
          status: "todo",
          priority: "medium",
          labelIds: [],
          assigneeId: null,
          sprintId: null,
          order: "a0",
          createdAt: 2_100,
          updatedAt: 2_100,
        },
      ],
      deletedIssueIds: [],
      nextIssueNumber: 4,
    });

    // Zero local change events emitted (prevents BroadcastChannel ping-pong)
    expect(events).toHaveLength(eventsBeforeRemote);
    expect(store.getState().data.issues[ISS_1]?.title).toBe("Edited in Tab B");
    expect(store.getState().data.issues[ISS_3]?.key).toBe("TRK-3");
    expect(store.getState().data.nextIssueNumber).toBe(4);

    // ISS_1 undo entry was pruned; ISS_2 undo entry remains intact!
    expect(store.getState().history.past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().data.issues[ISS_2]?.priority).toBe("none");
    expect(store.getState().data.issues[ISS_1]?.title).toBe("Edited in Tab B");

    // Remote deletion removes ISS_3 cleanly
    store.getState().applyRemoteChanges({
      upsertedIssues: [],
      deletedIssueIds: [ISS_3],
    });
    expect(store.getState().data.issues[ISS_3]).toBeUndefined();

    // replaceAll clears history and emits isFullReplace: true
    const replacement = createEmptyDataState();
    createIssueCommand.run(replacement, {
      id: ISS_2,
      title: "Replacement",
      now: 3_000,
    });
    store.getState().dispatch(replaceAllDataCommand, {
      data: replacement,
      reason: "Import JSON",
    });
    expect(store.getState().history).toEqual({ past: [], future: [] });
    expect(events.at(-1)).toEqual({
      changedIssueIds: [ISS_2],
      deletedIssueIds: [ISS_1],
      changedLabelIds: [],
      deletedLabelIds: [],
      isFullReplace: true,
    });
  });

  it("executes batch mutations and patch undo/redo on a 10,000-issue dataset with compact O(diff) patches", () => {
    const bulkData = createEmptyDataState();
    for (let i = 1; i <= 10_000; i += 1) {
      const id = brandIssueId(`iss-${String(i)}`);
      bulkData.issues[id] = {
        id,
        key: `TRK-${String(i)}`,
        title: `Issue ${String(i)}`,
        description: "",
        status: "backlog",
        priority: "none",
        labelIds: [],
        assigneeId: null,
        sprintId: null,
        order: "a0",
        createdAt: 1_000,
        updatedAt: 1_000,
      };
    }
    bulkData.nextIssueNumber = 10_001;

    const store = createDataStore({
      initialData: bulkData,
      initialStatus: "ready",
      clock: () => 2_000,
    });

    const movedIds = Array.from({ length: 12 }, (_, idx) =>
      brandIssueId(`iss-${String(idx + 1)}`),
    );
    store.getState().dispatch(bulkMoveIssuesCommand, {
      ids: movedIds,
      status: "done",
      afterOrder: null,
      beforeOrder: null,
      now: 2_000,
    });

    expect(store.getState().history.past).toHaveLength(1);
    const entry = store.getState().history.past[0];
    expect(entry?.issueIds).toHaveLength(12);
    // Compact diff: <= 36 scalar patches for 12 issues despite 10,000 issues in memory
    expect(entry?.patches.length).toBeLessThanOrEqual(36);

    store.getState().undo();
    expect(store.getState().data.issues[brandIssueId("iss-1")]?.status).toBe(
      "backlog",
    );
    store.getState().redo();
    expect(store.getState().data.issues[brandIssueId("iss-12")]?.status).toBe(
      "done",
    );

    // Deleting an issue and undoing restores it seamlessly
    store.getState().dispatch(deleteIssueCommand, {
      id: brandIssueId("iss-5"),
    });
    expect(
      store.getState().data.issues[brandIssueId("iss-5")],
    ).toBeUndefined();
    store.getState().undo();
    expect(store.getState().data.issues[brandIssueId("iss-5")]?.key).toBe(
      "TRK-5",
    );
  });
});
```

Create `src/store/ui-store.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import { brandIssueId } from "../domain/index.ts";
import { createUiStore } from "./ui-store.ts";

const ID_1 = brandIssueId("iss-1");
const ID_2 = brandIssueId("iss-2");
const ID_3 = brandIssueId("iss-3");
const ID_4 = brandIssueId("iss-4");

describe("Ephemeral UI Zustand store", () => {
  it("manages theme, focused issue, toggle/range selection, and overlay flags independently of history", () => {
    const ui = createUiStore({ initialTheme: "dark" });
    expect(ui.getState().theme).toBe("dark");

    ui.getState().toggleTheme();
    expect(ui.getState().theme).toBe("light");
    ui.getState().setTheme("dark");
    expect(ui.getState().theme).toBe("dark");

    ui.getState().setFocusedIssue(ID_2);
    expect(ui.getState().focusedIssueId).toBe(ID_2);

    // Toggle select sets anchor; Shift-range selects contiguous slice in visibleOrder
    ui.getState().toggleIssueSelection(ID_2);
    expect(ui.getState().selectedIssueIds).toEqual([ID_2]);

    ui.getState().selectIssueRange(ID_4, [ID_1, ID_2, ID_3, ID_4]);
    expect(ui.getState().selectedIssueIds).toEqual([ID_2, ID_3, ID_4]);

    // Toggling off removes one ID; clearSelection empties selection
    ui.getState().toggleIssueSelection(ID_3);
    expect(ui.getState().selectedIssueIds).toEqual([ID_2, ID_4]);
    ui.getState().clearSelection();
    expect(ui.getState().selectedIssueIds).toEqual([]);

    ui.getState().setPaletteOpen(true);
    ui.getState().setShortcutHelpOpen(true);
    ui.getState().setCreateIssueOpen(true);
    expect(ui.getState().isPaletteOpen).toBe(true);
    expect(ui.getState().isShortcutHelpOpen).toBe(true);
    expect(ui.getState().isCreateIssueOpen).toBe(true);

    // closeTopOverlay closes one overlay in priority order, then clears selection
    ui.getState().toggleIssueSelection(ID_1);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().isPaletteOpen).toBe(false);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().isCreateIssueOpen).toBe(false);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().isShortcutHelpOpen).toBe(false);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().selectedIssueIds).toEqual([]);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(false);
  });
});
```

Run:
```powershell
npx vitest run src/store/history.test.ts src/store/data-store.test.ts src/store/ui-store.test.ts
```
Expected: FAIL because `src/store/history.ts`, `src/store/data-store.ts`, and `src/store/ui-store.ts` do not exist yet.

- [ ] **Step 2: Implement `history.ts`, `data-store.ts`, `ui-store.ts`, `src/store/index.ts`, wire `App.tsx` to `useUiStore`, and update `README.md` (Green)**

Create `src/store/history.ts`:
```ts
import type { Patch } from "immer";

import {
  type DataState,
  type IssueId,
  type LabelId,
  parseIssueId,
  parseLabelId,
} from "../domain/index.ts";

export const HISTORY_LIMIT = 100;
export const COALESCE_WINDOW_MS = 1_000;

export interface HistoryEntry {
  readonly label: string;
  readonly patches: readonly Patch[];
  readonly inversePatches: readonly Patch[];
  readonly issueIds: readonly IssueId[];
  readonly timestamp: number;
  readonly coalesceKey?: string | undefined;
}

export interface HistoryStacks {
  readonly past: readonly HistoryEntry[];
  readonly future: readonly HistoryEntry[];
}

export interface StoreChangeEvent {
  readonly changedIssueIds: readonly IssueId[];
  readonly deletedIssueIds: readonly IssueId[];
  readonly changedLabelIds: readonly LabelId[];
  readonly deletedLabelIds: readonly LabelId[];
  readonly isFullReplace: boolean;
}

export function createEmptyHistory(): HistoryStacks {
  return { past: [], future: [] };
}

export function extractChangeEvent(
  prevData: Readonly<DataState>,
  nextData: Readonly<DataState>,
  patches: readonly Patch[],
  isFullReplace: boolean,
): StoreChangeEvent {
  if (isFullReplace) {
    const changedIssueIds: IssueId[] = [];
    const deletedIssueIds: IssueId[] = [];
    const changedLabelIds: LabelId[] = [];
    const deletedLabelIds: LabelId[] = [];

    for (const rawId of Object.keys(nextData.issues)) {
      const parsed = parseIssueId(rawId);
      if (parsed.ok) {
        changedIssueIds.push(parsed.value);
      }
    }
    for (const rawId of Object.keys(prevData.issues)) {
      if (!Object.hasOwn(nextData.issues, rawId)) {
        const parsed = parseIssueId(rawId);
        if (parsed.ok) {
          deletedIssueIds.push(parsed.value);
        }
      }
    }
    for (const rawId of Object.keys(nextData.labels)) {
      const parsed = parseLabelId(rawId);
      if (parsed.ok) {
        changedLabelIds.push(parsed.value);
      }
    }
    for (const rawId of Object.keys(prevData.labels)) {
      if (!Object.hasOwn(nextData.labels, rawId)) {
        const parsed = parseLabelId(rawId);
        if (parsed.ok) {
          deletedLabelIds.push(parsed.value);
        }
      }
    }

    return {
      changedIssueIds,
      deletedIssueIds,
      changedLabelIds,
      deletedLabelIds,
      isFullReplace: true,
    };
  }

  const touchedIssues = new Set<IssueId>();
  const touchedLabels = new Set<LabelId>();

  for (const patch of patches) {
    const root = patch.path[0];
    const rawId = patch.path[1];
    if (root === "issues" && typeof rawId === "string") {
      const parsed = parseIssueId(rawId);
      if (parsed.ok) {
        touchedIssues.add(parsed.value);
      }
    } else if (root === "labels" && typeof rawId === "string") {
      const parsed = parseLabelId(rawId);
      if (parsed.ok) {
        touchedLabels.add(parsed.value);
      }
    }
  }

  const changedIssueIds: IssueId[] = [];
  const deletedIssueIds: IssueId[] = [];
  for (const id of touchedIssues) {
    if (Object.hasOwn(nextData.issues, id)) {
      changedIssueIds.push(id);
    } else {
      deletedIssueIds.push(id);
    }
  }

  const changedLabelIds: LabelId[] = [];
  const deletedLabelIds: LabelId[] = [];
  for (const id of touchedLabels) {
    if (Object.hasOwn(nextData.labels, id)) {
      changedLabelIds.push(id);
    } else {
      deletedLabelIds.push(id);
    }
  }

  return {
    changedIssueIds,
    deletedIssueIds,
    changedLabelIds,
    deletedLabelIds,
    isFullReplace: false,
  };
}

export function pushHistoryEntry(
  history: HistoryStacks,
  entry: HistoryEntry,
  allowCoalesce: boolean,
): HistoryStacks {
  const last = history.past.at(-1);
  if (
    allowCoalesce &&
    last !== undefined &&
    entry.coalesceKey !== undefined &&
    last.coalesceKey === entry.coalesceKey &&
    entry.timestamp - last.timestamp <= COALESCE_WINDOW_MS
  ) {
    const mergedIds = Array.from(new Set([...last.issueIds, ...entry.issueIds]));
    const mergedEntry: HistoryEntry = {
      label: entry.label,
      patches: [...last.patches, ...entry.patches],
      inversePatches: [...entry.inversePatches, ...last.inversePatches],
      issueIds: mergedIds,
      timestamp: entry.timestamp,
      coalesceKey: entry.coalesceKey,
    };
    return {
      past: [...history.past.slice(0, -1), mergedEntry],
      future: [],
    };
  }

  const appended = [...history.past, entry];
  const capped =
    appended.length > HISTORY_LIMIT
      ? appended.slice(appended.length - HISTORY_LIMIT)
      : appended;

  return {
    past: capped,
    future: [],
  };
}

export function pruneConflictingHistory(
  history: HistoryStacks,
  remoteIssueIds: ReadonlySet<IssueId>,
): HistoryStacks {
  if (remoteIssueIds.size === 0) {
    return history;
  }
  const hasNoOverlap = (entry: HistoryEntry): boolean =>
    !entry.issueIds.some((id) => remoteIssueIds.has(id));

  return {
    past: history.past.filter(hasNoOverlap),
    future: history.future.filter(hasNoOverlap),
  };
}
```

Create `src/store/data-store.ts`:
```ts
import { applyPatches, enablePatches, produce, produceWithPatches } from "immer";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import {
  type Command,
  createEmptyDataState,
  type DataState,
  type DomainError,
  err,
  type Issue,
  type IssueId,
  ok,
  parseDataState,
  type Result,
} from "../domain/index.ts";
import {
  createEmptyHistory,
  extractChangeEvent,
  type HistoryEntry,
  type HistoryStacks,
  pruneConflictingHistory,
  pushHistoryEntry,
  type StoreChangeEvent,
} from "./history.ts";

enablePatches();

export type StoreStatus = "loading" | "ready" | "memory-only" | "error";

export interface LastMutationSummary {
  readonly label: string;
  readonly canUndo: boolean;
  readonly timestamp: number;
}

export interface RemoteChangesPayload {
  readonly upsertedIssues: readonly Issue[];
  readonly deletedIssueIds: readonly IssueId[];
  readonly nextIssueNumber?: number | undefined;
}

export type StoreChangeListener = (event: StoreChangeEvent) => void;

export interface StoreState {
  readonly data: DataState;
  readonly status: StoreStatus;
  readonly history: HistoryStacks;
  readonly lastMutation: LastMutationSummary | null;
  readonly dispatch: <P>(cmd: Command<P>, payload: P) => boolean;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly endCoalesce: () => void;
  readonly hydrate: (
    data: DataState,
    status?: Exclude<StoreStatus, "loading">,
  ) => Result<void, DomainError>;
  readonly setStatus: (status: StoreStatus) => void;
  readonly applyRemoteChanges: (payload: RemoteChangesPayload) => void;
  readonly subscribeToChanges: (listener: StoreChangeListener) => () => void;
}

export interface CreateDataStoreOptions {
  readonly initialData?: DataState | undefined;
  readonly initialStatus?: StoreStatus | undefined;
  readonly clock?: (() => number) | undefined;
}

export type DataStoreApi = StoreApi<StoreState>;

export function createDataStore(
  options?: CreateDataStoreOptions,
): DataStoreApi {
  const clock = options?.clock ?? (() => Date.now());
  const listeners = new Set<StoreChangeListener>();
  let coalesceWindowOpen = false;

  function emitChange(event: StoreChangeEvent): void {
    if (
      !event.isFullReplace &&
      event.changedIssueIds.length === 0 &&
      event.deletedIssueIds.length === 0 &&
      event.changedLabelIds.length === 0 &&
      event.deletedLabelIds.length === 0
    ) {
      return;
    }
    for (const listener of listeners) {
      listener(event);
    }
  }

  return createStore<StoreState>((set, get) => ({
    data: options?.initialData ?? createEmptyDataState(),
    status: options?.initialStatus ?? "loading",
    history: createEmptyHistory(),
    lastMutation: null,

    dispatch: <P>(cmd: Command<P>, payload: P): boolean => {
      const current = get();
      const label = cmd.label(payload, current.data);
      const [nextData, patches, inversePatches] = produceWithPatches<
        DataState,
        DataState
      >(current.data, (draft) => {
        cmd.run(draft, payload);
      });

      if (patches.length === 0) {
        return false;
      }

      const timestamp = clock();
      const isFullReplace = cmd.resetsHistory === true;
      const changeEvent = extractChangeEvent(
        current.data,
        nextData,
        patches,
        isFullReplace,
      );

      if (isFullReplace) {
        coalesceWindowOpen = false;
        set({
          data: nextData,
          history: createEmptyHistory(),
          lastMutation: {
            label,
            canUndo: false,
            timestamp,
          },
        });
        emitChange(changeEvent);
        return true;
      }

      const coalesceKey = cmd.coalesceKey?.(payload);
      const entryIssueIds = [
        ...changeEvent.changedIssueIds,
        ...changeEvent.deletedIssueIds,
      ];
      const entry: HistoryEntry = {
        label,
        patches,
        inversePatches,
        issueIds: entryIssueIds,
        timestamp,
        coalesceKey,
      };

      const nextHistory = pushHistoryEntry(
        current.history,
        entry,
        coalesceWindowOpen,
      );
      coalesceWindowOpen = coalesceKey !== undefined;

      set({
        data: nextData,
        history: nextHistory,
        lastMutation: {
          label,
          canUndo: true,
          timestamp,
        },
      });
      emitChange(changeEvent);
      return true;
    },

    undo: (): boolean => {
      const current = get();
      const entry = current.history.past.at(-1);
      if (entry === undefined) {
        return false;
      }

      coalesceWindowOpen = false;
      const nextData = applyPatches(current.data, [...entry.inversePatches]);
      const changeEvent = extractChangeEvent(
        current.data,
        nextData,
        entry.inversePatches,
        false,
      );

      set({
        data: nextData,
        history: {
          past: current.history.past.slice(0, -1),
          future: [entry, ...current.history.future],
        },
      });
      emitChange(changeEvent);
      return true;
    },

    redo: (): boolean => {
      const current = get();
      const entry = current.history.future[0];
      if (entry === undefined) {
        return false;
      }

      coalesceWindowOpen = false;
      const nextData = applyPatches(current.data, [...entry.patches]);
      const changeEvent = extractChangeEvent(
        current.data,
        nextData,
        entry.patches,
        false,
      );

      set({
        data: nextData,
        history: {
          past: [...current.history.past, entry],
          future: current.history.future.slice(1),
        },
      });
      emitChange(changeEvent);
      return true;
    },

    endCoalesce: (): void => {
      coalesceWindowOpen = false;
    },

    hydrate: (
      data: DataState,
      status: Exclude<StoreStatus, "loading"> = "ready",
    ): Result<void, DomainError> => {
      const validated = parseDataState(data);
      if (!validated.ok) {
        set({ status: "error" });
        return err(validated.error);
      }
      coalesceWindowOpen = false;
      set({
        data: structuredClone(validated.value),
        status,
        history: createEmptyHistory(),
        lastMutation: null,
      });
      return ok(undefined);
    },

    setStatus: (status: StoreStatus): void => {
      set({ status });
    },

    applyRemoteChanges: (payload: RemoteChangesPayload): void => {
      const current = get();
      const touchedIds = new Set<IssueId>(payload.deletedIssueIds);
      for (const issue of payload.upsertedIssues) {
        touchedIds.add(issue.id);
      }
      if (touchedIds.size === 0 && payload.nextIssueNumber === undefined) {
        return;
      }

      const nextData = produce<DataState, DataState>(current.data, (draft) => {
        for (const deletedId of payload.deletedIssueIds) {
          if (Object.hasOwn(draft.issues, deletedId)) {
            Reflect.deleteProperty(draft.issues, deletedId);
          }
        }
        for (const issue of payload.upsertedIssues) {
          draft.issues[issue.id] = structuredClone(issue);
        }
        if (
          payload.nextIssueNumber !== undefined &&
          payload.nextIssueNumber > draft.nextIssueNumber
        ) {
          draft.nextIssueNumber = payload.nextIssueNumber;
        }
      });

      coalesceWindowOpen = false;
      set({
        data: nextData,
        history: pruneConflictingHistory(current.history, touchedIds),
      });
    },

    subscribeToChanges: (listener: StoreChangeListener): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  }));
}

export const dataStore: DataStoreApi = createDataStore();

export function useDataStore<T>(selector: (state: StoreState) => T): T {
  return useStore(dataStore, selector);
}
```

Create `src/store/ui-store.ts`:
```ts
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import type { IssueId } from "../domain/index.ts";

export type Theme = "dark" | "light";

export interface UiStoreState {
  readonly theme: Theme;
  readonly focusedIssueId: IssueId | null;
  readonly selectedIssueIds: readonly IssueId[];
  readonly selectionAnchorId: IssueId | null;
  readonly isPaletteOpen: boolean;
  readonly isShortcutHelpOpen: boolean;
  readonly isCreateIssueOpen: boolean;
  readonly setTheme: (theme: Theme) => void;
  readonly toggleTheme: () => Theme;
  readonly syncThemeFromDom: () => void;
  readonly setFocusedIssue: (id: IssueId | null) => void;
  readonly toggleIssueSelection: (id: IssueId) => void;
  readonly selectIssueRange: (
    targetId: IssueId,
    visibleOrder: readonly IssueId[],
  ) => void;
  readonly clearSelection: () => void;
  readonly setPaletteOpen: (open: boolean) => void;
  readonly setShortcutHelpOpen: (open: boolean) => void;
  readonly setCreateIssueOpen: (open: boolean) => void;
  readonly closeTopOverlayOrSelection: () => boolean;
}

export interface CreateUiStoreOptions {
  readonly initialTheme?: Theme | undefined;
}

export type UiStoreApi = StoreApi<UiStoreState>;

function readDomTheme(): Theme {
  if (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-theme") === "light"
  ) {
    return "light";
  }
  return "dark";
}

function writeDomTheme(theme: Theme): void {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
  }
}

export function createUiStore(options?: CreateUiStoreOptions): UiStoreApi {
  const initialTheme = options?.initialTheme ?? readDomTheme();

  return createStore<UiStoreState>((set, get) => ({
    theme: initialTheme,
    focusedIssueId: null,
    selectedIssueIds: [],
    selectionAnchorId: null,
    isPaletteOpen: false,
    isShortcutHelpOpen: false,
    isCreateIssueOpen: false,

    setTheme: (theme: Theme): void => {
      writeDomTheme(theme);
      set({ theme });
    },

    toggleTheme: (): Theme => {
      const nextTheme: Theme = get().theme === "dark" ? "light" : "dark";
      writeDomTheme(nextTheme);
      set({ theme: nextTheme });
      return nextTheme;
    },

    syncThemeFromDom: (): void => {
      const domTheme = readDomTheme();
      if (get().theme !== domTheme) {
        set({ theme: domTheme });
      }
    },

    setFocusedIssue: (id: IssueId | null): void => {
      set({ focusedIssueId: id });
    },

    toggleIssueSelection: (id: IssueId): void => {
      const current = get().selectedIssueIds;
      const exists = current.includes(id);
      const next = exists
        ? current.filter((item) => item !== id)
        : [...current, id];
      set({
        selectedIssueIds: next,
        selectionAnchorId: id,
      });
    },

    selectIssueRange: (
      targetId: IssueId,
      visibleOrder: readonly IssueId[],
    ): void => {
      const anchor = get().selectionAnchorId ?? get().focusedIssueId ?? targetId;
      const anchorIndex = visibleOrder.indexOf(anchor);
      const targetIndex = visibleOrder.indexOf(targetId);

      if (anchorIndex === -1 || targetIndex === -1) {
        set({
          selectedIssueIds: [targetId],
          selectionAnchorId: targetId,
        });
        return;
      }

      const start = Math.min(anchorIndex, targetIndex);
      const end = Math.max(anchorIndex, targetIndex);
      const rangeIds = visibleOrder.slice(start, end + 1);
      const merged = Array.from(
        new Set([...get().selectedIssueIds, ...rangeIds]),
      );
      set({ selectedIssueIds: merged });
    },

    clearSelection: (): void => {
      set({ selectedIssueIds: [], selectionAnchorId: null });
    },

    setPaletteOpen: (open: boolean): void => {
      set({ isPaletteOpen: open });
    },

    setShortcutHelpOpen: (open: boolean): void => {
      set({ isShortcutHelpOpen: open });
    },

    setCreateIssueOpen: (open: boolean): void => {
      set({ isCreateIssueOpen: open });
    },

    closeTopOverlayOrSelection: (): boolean => {
      const state = get();
      if (state.isPaletteOpen) {
        set({ isPaletteOpen: false });
        return true;
      }
      if (state.isCreateIssueOpen) {
        set({ isCreateIssueOpen: false });
        return true;
      }
      if (state.isShortcutHelpOpen) {
        set({ isShortcutHelpOpen: false });
        return true;
      }
      if (state.selectedIssueIds.length > 0) {
        set({ selectedIssueIds: [], selectionAnchorId: null });
        return true;
      }
      return false;
    },
  }));
}

export const uiStore: UiStoreApi = createUiStore();

export function useUiStore<T>(selector: (state: UiStoreState) => T): T {
  return useStore(uiStore, selector);
}
```

Create `src/store/index.ts`:
```ts
export {
  createDataStore,
  type CreateDataStoreOptions,
  dataStore,
  type DataStoreApi,
  type LastMutationSummary,
  type RemoteChangesPayload,
  type StoreChangeListener,
  type StoreState,
  type StoreStatus,
  useDataStore,
} from "./data-store.ts";
export {
  COALESCE_WINDOW_MS,
  createEmptyHistory,
  extractChangeEvent,
  HISTORY_LIMIT,
  type HistoryEntry,
  type HistoryStacks,
  pruneConflictingHistory,
  pushHistoryEntry,
  type StoreChangeEvent,
} from "./history.ts";
export {
  createUiStore,
  type CreateUiStoreOptions,
  type Theme,
  uiStore,
  type UiStoreApi,
  type UiStoreState,
  useUiStore,
} from "./ui-store.ts";
```

Update `src/app/App.tsx` to read and toggle theme through `useUiStore` (keeping the exact accessible markup, landmarks, and `data-theme` behavior):
```tsx
import { type JSX, useLayoutEffect } from "react";

import { type Theme, useUiStore } from "../store/index.ts";

export function App(): JSX.Element {
  const theme = useUiStore((state) => state.theme);
  const toggleTheme = useUiStore((state) => state.toggleTheme);
  const syncThemeFromDom = useUiStore((state) => state.syncThemeFromDom);

  useLayoutEffect(() => {
    syncThemeFromDom();
  }, [syncThemeFromDom]);

  const nextTheme: Theme = theme === "dark" ? "light" : "dark";

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        backgroundColor: "var(--color-bg-app)",
        color: "var(--color-text-primary)",
      }}
    >
      <header
        className="flex items-center justify-between px-4 py-2.5 border-b"
        style={{
          backgroundColor: "var(--color-bg-surface)",
          borderColor: "var(--color-border-subtle)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="text-xs px-1.5 py-0.5 rounded font-medium"
            style={{
              fontFamily: "var(--font-mono)",
              backgroundColor: "var(--color-bg-elevated)",
              color: "var(--color-accent-text)",
              border: "1px solid var(--color-border-subtle)",
            }}
          >
            TRK
          </span>
          <h1 className="text-sm font-semibold m-0">Trackline</h1>
        </div>
        <button
          type="button"
          onClick={() => {
            toggleTheme();
          }}
          className="min-h-6 text-xs px-2.5 py-1 rounded cursor-pointer transition-colors duration-150"
          style={{
            backgroundColor: "var(--color-bg-elevated)",
            color: "var(--color-text-primary)",
            border: "1px solid var(--color-border-strong)",
          }}
        >
          Switch to {nextTheme} theme
        </button>
      </header>

      <main className="flex-1 p-6 max-w-3xl">
        <section
          className="p-4 rounded border"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          <div className="flex items-center gap-2 mb-1.5">
            <span
              className="text-xs"
              style={{
                fontFamily: "var(--font-mono)",
                color: "var(--color-text-muted)",
              }}
            >
              TRK-001
            </span>
            <h2 className="text-sm font-medium m-0">
              Local-first issue workspace initialized
            </h2>
          </div>
          <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
            Keyboard-first sprint and issue tracking with instant local persistence and
            patch-based undo/redo.
          </p>
        </section>
      </main>
    </div>
  );
}
```

Update `src/app/App.test.tsx` `beforeEach` so `uiStore` syncs with the reset DOM `data-theme="dark"` attribute before each test:
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { uiStore } from "../store/index.ts";
import { App } from "./App.tsx";

describe("App foundation shell", () => {
  beforeEach(() => {
    uiStore.getState().setTheme("dark");
  });

  it("renders semantic landmarks and issue key preview", () => {
    render(<App />);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: /trackline/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("TRK-001")).toBeInTheDocument();
  });

  it("toggles document data-theme between dark and light and initializes from light", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    const toggleToLight = screen.getByRole("button", {
      name: /switch to light theme/i,
    });
    await user.click(toggleToLight);

    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    const toggleToDark = screen.getByRole("button", {
      name: /switch to dark theme/i,
    });
    await user.click(toggleToDark);
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");

    unmount();
    document.documentElement.setAttribute("data-theme", "light");
    render(<App />);
    expect(
      screen.getByRole("button", { name: /switch to dark theme/i }),
    ).toBeInTheDocument();
  });
});
```

Update the project status callout in `README.md` (line 8):
- Replace:
  `> **Project status:** Milestone 0 (`M0 Foundation`) complete — strict TypeScript, WCAG 2.2 AA token verification, enforced 7-layer `eslint-plugin-boundaries` architecture, Playwright + axe-core CI, and ADRs 0001–0007 are live. Follow implementation progress in [2026-12-29-trackline-design.md](./docs/superpowers/specs/2026-12-29-trackline-design.md).`
- With:
  `> **Project status:** Milestone 1 (`M1 Domain & Store`) complete — pure TypeScript domain entities, branded IDs, Zod v4 workspace invariant schemas, fractional ordering, v1 mutation commands, and the Zustand + Immer 100-step coalescing patch undo/redo store are live. Follow implementation progress in [2026-12-29-trackline-design.md](./docs/superpowers/specs/2026-12-29-trackline-design.md).`

- [ ] **Step 3: Run full CI quality suite locally (including build, bundle size budget, and Playwright Chromium + WebKit E2E + axe)**

Run:
```powershell
npm run format
npm run typecheck
npm run lint
npm run format:check
npm run test:coverage
npm run build
npm run size
npm run e2e
```
Expected: Every gate exits 0 — V8 coverage ≥ 95% on `src/domain/` and `src/store/`, `size-limit` well under 180 kB gzip, and zero Playwright/axe violations across Chromium and WebKit in dark and light themes.

- [ ] **Step 4: Commit, open Task 4 PR into `dev`, squash-merge, and promote Milestone 1 (`dev → main`) tagged `v0.2.0`**

Run:
```powershell
git add src/store src/app/App.tsx src/app/App.test.tsx README.md
git commit -m "feat(store): add Zustand + Immer patch undo/redo store and ephemeral UI store"
git push -u origin feat/m1-zustand-patch-store
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head feat/m1-zustand-patch-store --title "feat(store): add Zustand + Immer patch undo/redo store and ephemeral UI store" --body "## What`n- Implement 100-step patch history with 1000 ms text coalescing, blur window termination, and remote tab conflict pruning`n- Implement createDataStore / useDataStore with produceWithPatches dispatch, undo, redo, hydrate, applyRemoteChanges, and dirty-ID change events`n- Implement separate ephemeral createUiStore / useUiStore and wire theme switcher in App.tsx`n- Update README.md status to Milestone 1 (M1 Domain & Store)`n`n## How to test`n- npm run typecheck && npm run lint && npm run format:check`n- npm run test:coverage`n- npm run build && npm run size`n- npm run e2e"
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch

# Milestone M1 Release PR: dev -> main (merge commit to preserve shared Git ancestry)
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base main --head dev --title "chore(release): v0.2.0 — M1 Domain & Store" --body "## Milestone M1 Domain & Store`nPromotes pure domain primitives, branded IDs, fractional ordering, Zod v4 entity & workspace invariant schemas, all 9 v1 pure mutation commands, and the Zustand + Immer patch undo/redo + ephemeral UI stores from dev to main."
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --merge
git checkout main
git pull origin main
git tag -a v0.2.0 -m "v0.2.0 — M1 Domain & Store"
git push origin v0.2.0
git checkout dev
git pull origin dev
git merge --ff-only origin/main
git push origin dev
```
Expected: `M1 Domain & Store` lands cleanly via 4 squash-merged task PRs into `dev`, followed by 1 milestone release PR (`dev → main`) tagged `v0.2.0`, with `dev` fast-forwarded to `main` ready for `M2 Persistence`.
