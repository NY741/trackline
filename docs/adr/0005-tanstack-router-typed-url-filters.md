# ADR 0005: TanStack Router with Typed, URL-Only Filter State

- **Date:** 2026-12-29
- **Status:** Accepted

## Context

In issue trackers, filtered views ("high-priority bugs in current sprint") are routinely bookmarked and shared via links. Mirroring filter state in both Zustand and `window.location.search` creates two sources of truth that drift on Back/Forward navigation or deep links.

## Decision

We use TanStack Router with a Zod search-parameter schema shared across `/board` and `/list`:

- The URL query string is the **sole** source of filter, search, and sort state.
- Invalid query parameter values are dropped per-field via `.catch(...)` so malformed links never crash the app.
- Free-text search uses debounced `replace` navigation (200 ms), while discrete filter changes push history entries so browser Back undoes filter selections naturally.

## Consequences

- **Positive:** Compile-time type safety on every route and filter parameter; zero URL/store sync bugs; board and list views preserve active filters automatically when switching views.
- **Negative:** Adds TanStack Router to the initial bundle (tracked within our 180 KB gzip `size-limit` budget).
