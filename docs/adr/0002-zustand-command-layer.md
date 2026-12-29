# ADR 0002: Zustand Store with Explicit Command Layer

- **Date:** 2026-12-29
- **Status:** Accepted

## Context

Trackline supports multiple entry points for every user mutation: pointer drag-and-drop, keyboard shortcuts, inline pickers, bulk actions, the `Cmd+K` command palette, and undo/redo. Scattering state mutations across ad-hoc store setters makes undo labeling, batching, and persistence tracking fragile.

## Decision

We pair a lightweight Zustand store (for narrow selector subscriptions) with a single `dispatch(command, payload)` pipeline consuming pure `Command<P>` objects defined in `src/domain/`:

- Each `Command<P>` declares `type`, `label(payload)` (human-readable description for toasts and palette), and `run(draft, payload)`.
- Ephemeral UI state (selection, active overlays, theme) lives in a separate small store outside history and persistence.

## Consequences

- **Positive:** Palette actions, keyboard shortcuts, drag-and-drop, and tests execute identical command objects; selector-based subscriptions prevent unnecessary re-renders across 10,000 issues.
- **Negative:** Every new data mutation requires defining a typed command object rather than calling an inline state setter.
