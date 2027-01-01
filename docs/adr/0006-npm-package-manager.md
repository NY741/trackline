# ADR 0006: npm as Package Manager

- **Date:** 2026-12-29
- **Status:** Accepted

## Context

Contributors and interviewers cloning a portfolio repository expect zero friction when installing dependencies locally, and CI pipelines require deterministic lockfile installs.

## Decision

We standardize on **npm** (`package-lock.json` committed, `npm ci` in GitHub Actions with built-in `actions/setup-node` caching).

## Consequences

- **Positive:** Ships with every Node.js installation with no global setup step (`corepack` or separate binary install); universally supported by Vercel and GitHub Actions out of the box.
- **Negative:** Slightly slower cold installs than `pnpm` and lacks `pnpm`'s strict phantom-dependency isolation by default (mitigated by explicit ESLint and TypeScript checks).
