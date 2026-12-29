# ADR 0003: Immer Patches for Undo/Redo, Persistence Diffs, and Multi-Tab Sync

- **Date:** 2026-12-29
- **Status:** Accepted

## Context

With up to 10,000 issues loaded in memory, snapshot-based undo libraries (`past: DataState[]`) copy megabytes of object graphs per action, while hand-written `undo()` functions on every command invite subtle state-restoration bugs—especially on bulk operations and coalesced text edits.

## Decision

We execute commands through Immer's `produceWithPatches`:

- `past` and `future` stacks (capped at 100 entries) store compact `{ label, patches, inversePatches, issueIds, timestamp, coalesceKey? }` records.
- Consecutive text edits sharing a `coalesceKey` within 1,000 ms merge into a single history entry.
- Changed and deleted entity IDs are derived directly from the emitted patch paths to drive IndexedDB write-behind batching and `BroadcastChannel` tab notifications.
- When a sibling tab modifies an issue ID, receiving tabs prune local undo entries touching that ID so `Cmd+Z` cannot silently overwrite another tab's newer edit.

## Consequences

- **Positive:** O(diff) memory per undo step even on 10k datasets; impossible for a command's `do` and `undo` logic to drift apart; one mechanism powers undo, persistence, and tab sync.
- **Negative:** Requires `enablePatches()` at startup and disciplined mutation of the Immer draft rather than replacing top-level maps wholesale (except `data/replaceAll`, which intentionally clears history).
