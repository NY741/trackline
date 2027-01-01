# Trackline Architecture

## Layer Topology & Enforced Boundaries

Trackline organizes `src/` into seven architectural layers enforced at lint time by `eslint-plugin-boundaries` (`eslint.config.mjs`) and tested in `src/lib/boundaries.test.ts`:

| Layer             | Responsibility                                                                              | Allowed Internal Dependencies                                                       |
| ----------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/domain`      | Pure TypeScript entities, branded IDs, Zod schemas, `Result`, commands, fractional ordering | `domain` only (no React, Zustand, or Dexie)                                         |
| `src/lib`         | Generic, framework-agnostic utilities                                                       | `lib` only                                                                          |
| `src/ui`          | Shared accessible Radix-based UI primitives                                                 | `ui`, `lib`                                                                         |
| `src/store`       | Zustand store, `dispatch` pipeline, patch-based undo/redo history                           | `store`, `domain`, `lib`                                                            |
| `src/persistence` | Dexie IndexedDB schema, migrations, 300 ms write-behind queue, `BroadcastChannel` tab sync  | `persistence`, `domain`, `lib`                                                      |
| `src/features/*`  | User-facing vertical slices (`issues`, `filters`, `palette`, `shortcuts`, `settings`)       | Own feature, other features **via `index.ts` only**, `domain`, `store`, `ui`, `lib` |
| `src/app`         | Composition root: router, providers, error boundaries, wiring `store` to `persistence`      | All layers                                                                          |

## Mutation & State Data Flow

```mermaid
flowchart LR
  UI["features/* (React)"] -->|"dispatch(command, payload)"| Store["store (Zustand + Immer)"]
  Store -->|"produceWithPatches"| Domain["domain (pure TS commands)"]
  Store -->|"push {patches, inversePatches}"| History["history (100-entry undo/redo)"]
  Store -->|"changed/deleted IDs"| Persist["persistence (300ms Dexie write-behind)"]
  Persist --> IDB[("IndexedDB")]
  Persist -->|"BroadcastChannel"| Tabs["Other open tabs"]
  Tabs -->|"reload changed IDs & prune conflicting undo entries"| Store
  URL["URL search params (TanStack Router)"] -->|"validated filters"| UI
```

1. **In-memory store is the source of truth:** UI interactions dispatch typed `Command<P>` objects synchronously against Zustand + Immer, keeping Interaction to Next Paint (INP) under 100 ms even with 10,000 issues.
2. **One patch stream powers three subsystems:** Immer's `produceWithPatches` generates forward and inverse patches for universal undo/redo, extracts dirty entity IDs for batched Dexie writes, and notifies sibling tabs over `BroadcastChannel`.
3. **URL-only filter state:** Filter and sort criteria live exclusively in TanStack Router's Zod-validated search parameters so deep links and browser Back/Forward work without state synchronization bugs.
