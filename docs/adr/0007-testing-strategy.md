# ADR 0007: Layered Testing Strategy (TDD for Logic, User-Centric UI & Axe E2E)

- **Date:** 2026-12-29
- **Status:** Accepted

## Context

A portfolio project targeting Mid-level Frontend Engineering roles must prove both algorithmic correctness (patch undo, fractional ordering, migrations, URL parsing) and real-browser accessibility/UX without brittle implementation-detail tests.

## Decision

We adopt a four-layer testing strategy enforced in CI:

1. **Unit (Vitest, >= 95% target on logic):** Strict TDD (`red -> green -> refactor`) for `domain/`, history, filter predicates, Zod schemas, and contrast/boundary invariants.
2. **Integration (Vitest + `fake-indexeddb`, >= 85% target):** Write-behind batching, Dexie migrations, corruption recovery, and mocked `BroadcastChannel` tab sync.
3. **Component (Vitest + Testing Library + `user-event`, >= 80% target):** Keyboard navigation, focus trapping/restoration, pickers, and command palette queried strictly by accessible roles and labels.
4. **End-to-End (Playwright Chromium + WebKit + `@axe-core/playwright`):** Critical user journeys plus zero WCAG 2.2 AA axe violations on every primary screen.

## Consequences

- **Positive:** Fast feedback loop on core state logic; accessibility regressions are caught automatically by role-based queries and axe-core; refactoring component internals does not break tests.
- **Negative:** Maintaining WebKit + Chromium E2E and coverage gates requires discipline on every PR.
