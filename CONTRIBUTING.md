# Contributing to Trackline

Trackline follows a strict, test-backed `feature -> dev -> main` workflow so `main` only receives completed, verified milestones.

## Branch & Pull Request Workflow

1. Create a short-lived task branch from **`dev`** named after the change type:
   - `feat/<topic>`, `fix/<topic>`, `test/<topic>`, `refactor/<topic>`, `chore/<topic>`, `docs/<topic>`
2. Scope each branch to **one implementation-plan task**.
3. Follow **TDD** (`red -> green -> refactor`) for `src/domain/`, `src/store/`, and `src/persistence/`, and include component/E2E tests in the same PR for UI work.
4. Open a Pull Request targeting **`dev`** using `.github/pull_request_template.md` and **squash-merge** once all CI checks pass.
5. When a milestone (`M0`..`M8`) is complete on `dev`, open a release Pull Request from **`dev` → `main`**, merge with a **merge commit** (preserving shared Git ancestry between `dev` and `main`), and tag the milestone (`v0.1.0`..`v1.0.0`).

## Commit Conventions

Commits follow [Conventional Commits](https://www.conventionalcommits.org/) and are validated automatically by Husky + `commitlint`:

```text
feat(issues): add keyboard reordering on board
fix(store): drop stale history entries on remote tab change
docs(adr): record Immer patch undo strategy
```

## Local Quality Gates

Run the full CI suite locally before pushing:

```bash
npm run typecheck
npm run lint
npm run format:check
npm run test:coverage
npm run build
npm run size
npm run e2e
```
