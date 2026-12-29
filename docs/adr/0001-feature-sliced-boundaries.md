# ADR 0001: Feature-Sliced Structure with Enforced Layer Boundaries

- **Date:** 2026-12-29
- **Status:** Accepted

## Context

As frontend applications grow beyond a handful of components, organizing solely by technical file type (`components/`, `hooks/`, `utils/`) blurs domain boundaries, allows UI components to talk directly to storage APIs, and makes business rules difficult to unit-test without mounting React trees.

## Decision

We organize `src/` into seven explicit layers (`app`, `features/*`, `domain`, `store`, `persistence`, `ui`, `lib`) and enforce allowed import directions via `eslint-plugin-boundaries` in `eslint.config.mjs`:

- `domain/` is pure TypeScript with zero internal or React/storage imports.
- Features encapsulate vertical slices and may only consume another feature through its public `index.ts` barrel.
- Components never import `persistence/`; `app/` wires `store` change events to `persistence`.

## Consequences

- **Positive:** Domain commands, ordering, and validation are 100% unit-testable in milliseconds without DOM setup; cross-feature coupling is visible at `index.ts` boundaries; regressions fail CI automatically.
- **Negative:** Shared code sometimes needs promotion to `ui/`, `domain/`, or `lib/` when two features both need low-level internals.
