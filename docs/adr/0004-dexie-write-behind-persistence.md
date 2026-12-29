# ADR 0004: Dexie/IndexedDB Write-Behind Persistence with Store as Source of Truth

- **Date:** 2026-12-29
- **Status:** Accepted

## Context

Trackline is a local-first static web app with no backend, yet must persist 10,000+ issues reliably across reloads, handle private-browsing or quota errors gracefully, and never block 60 fps keyboard or drag interactions on asynchronous disk writes.

## Decision

We use Dexie over IndexedDB as an asynchronous write-behind mirror of the in-memory store:

- On boot, all tables hydrate in a single read transaction and are validated with Zod before the store transitions to `"ready"`.
- Mutations update memory immediately; dirty entity IDs queue and flush in one `rw` transaction (`bulkPut`/`bulkDelete`) every 300 ms and on `pagehide` / `visibilitychange: hidden`.
- Missing IndexedDB degrades cleanly to `"memory-only"` mode with a persistent banner; `QuotaExceededError` and Zod corruption surface explicit export/recovery options without data loss.

## Consequences

- **Positive:** Zero async latency on filtering, sorting, and mutations; structured schema migrations via numbered Dexie versions; resilient degradation under hostile browser storage conditions.
- **Negative:** All workspace issues must fit comfortably in browser RAM (~5–10 MB for 10,000 issues, well within desktop/mobile budgets).
