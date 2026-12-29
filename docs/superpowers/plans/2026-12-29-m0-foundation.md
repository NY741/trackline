# Trackline M0 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish Trackline's production foundation (M0) — strict TypeScript + Vite + React 19 scaffold, WCAG-verified dark/light design tokens, enforced 7-layer `eslint-plugin-boundaries` architecture, bundle-size & commitlint gates, Playwright + axe-core accessibility harness with GitHub Actions CI, and initial documentation + ADRs 0001–0007.

**Architecture:** A feature-sliced single-page React 19 application (`app`, `features/*`, `domain`, `store`, `persistence`, `ui`, `lib`) styled with Tailwind CSS v4 consuming CSS custom-property design tokens (`[data-theme="dark"]` default and `[data-theme="light"]`). Every architectural boundary, accessibility contrast threshold, bundle budget, and commit rule is enforced programmatically by automated tests and CI jobs before feature code begins in M1.

**Tech Stack:** Vite 8, React 19, TypeScript 5.9 (strict+), Tailwind CSS 4 (`@tailwindcss/vite`), ESLint 9 (`typescript-eslint` strict-type-checked, `eslint-plugin-boundaries` 7, `jsx-a11y`, `react-hooks`, `simple-import-sort`), Prettier 3, Vitest 5 + Testing Library + `@vitest/coverage-v8`, Playwright + `@axe-core/playwright`, `size-limit`, Husky + `lint-staged` + `commitlint`, npm (`package-lock.json`), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-29-trackline-design.md`

## Global Constraints

- Package manager: **npm** (`package-lock.json` committed; `npm ci` in CI).
- TypeScript compiler flags: `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `noImplicitOverride: true`, `noFallthroughCasesInSwitch: true`, `verbatimModuleSyntax: true`.
- **No `any`** (`@typescript-eslint/no-explicit-any: "error"`).
- **No `as` type assertions** outside `*.test.ts(x)` (plus the future Dexie adapter and branded-id constructors).
- **Named exports only** across `src/` (only future TanStack Router route files if required by router conventions may use default exports).
- Layer import matrix (`eslint-plugin-boundaries`):
  - `domain` → nothing in `src/` (and no React/Zustand/Dexie imports)
  - `lib` → nothing in `src/`
  - `ui` → `ui`, `lib`
  - `store` → `store`, `domain`, `lib`
  - `persistence` → `persistence`, `domain`, `lib`
  - `features/<name>` → own `features/<name>`, other `features/<other>` **only via `src/features/<other>/index.ts`**, plus `domain`, `store`, `ui`, `lib`
  - `app` → everything in `src/`
- Accessibility budget: WCAG 2.2 AA, text contrast ≥ 4.5:1 in both dark and light themes, visible `:focus-visible` rings, `prefers-reduced-motion` respected, **zero axe violations** on primary screens.
- Performance budget: Initial JS (gzip) ≤ **180 KB** enforced by `size-limit`; Lighthouse Perf / A11y / Best Practices ≥ 95 and LCP < 1.5 s configured in `lighthouserc.json`.
- Git workflow: **One branch and Pull Request per task targeting `dev`** (Conventional Commits, squash-merged into `dev`), followed by a **Milestone Release Pull Request (`dev → main`)** merged via merge commit (`--merge`, preserving branch ancestry across milestones) and tagged `v0.1.0` (`origin`: `https://github.com/NY741/trackline.git`). Note: on Windows machines where GitHub CLI was recently installed, invoke `gh` (or `"C:\Program Files\GitHub CLI\gh.exe"` if `gh` is not yet in the current shell's `PATH`).

## Review Focus

1. **Muted or accent text tokens in either theme falling below WCAG 4.5:1 contrast against elevated surfaces:** `src/lib/contrast.test.ts` (Task 1) parses `src/styles/tokens.css` for both `:root` (dark) and `[data-theme="light"]` and asserts every text token (`--color-text-primary`, `--color-text-secondary`, `--color-text-muted`, `--color-accent-text`) achieves ≥ 4.5:1 contrast against every background surface (`--color-bg-app`, `--color-bg-surface`, `--color-bg-elevated`).
2. **Cross-feature deep imports bypassing a feature's public `index.ts` barrel:** `src/lib/boundaries.test.ts` (Task 2) creates real temporary module fixtures and verifies that `features/palette` importing `../issues/internal` fails with `boundaries/dependencies` while importing `../issues` (`index.ts`) passes.
3. **`src/domain/` accidentally importing React, Zustand, or Dexie:** `eslint.config.mjs` adds `no-restricted-imports` on `src/domain/**/*.{ts,tsx}` blocking `react`, `react-dom`, `zustand`, and `dexie`, pinned by a dedicated test case in `src/lib/boundaries.test.ts` (Task 2).
4. **Browser-level accessibility passing only in the default dark theme while light theme regresses:** `e2e/smoke.spec.ts` (Task 3) runs `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`) in **both** dark and light themes and asserts visible `:focus-visible` keyboard focus styles.
5. **Vitest sweeping `e2e/*.spec.ts` into unit test runs or failing coverage checks on config files:** `vitest.config.ts` (Task 1) scopes `include` strictly to `src/**/*.test.{ts,tsx}` and configures V8 coverage thresholds (`lines: 85`, `functions: 85`, `statements: 85`, `branches: 80`) excluding `src/main.tsx` and test files so `npm run test:coverage` passes deterministically.

---

## File Map (M0 Foundation)

- `.gitignore` — ignores `node_modules`, `dist`, `coverage`, `playwright-report`, `test-results`, `.lighthouseci`.
- `package.json` — project metadata, compatible dependencies, `size-limit` config, `lint-staged` config, and scripts (`dev`, `build`, `preview`, `typecheck`, `lint`, `format:check`, `test`, `test:coverage`, `size`, `e2e`).
- `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json` — strict+ TypeScript configuration.
- `vite.config.ts` — Vite 8 + React + Tailwind v4 configuration.
- `vitest.config.ts` — Vitest 5 jsdom test runner + V8 coverage thresholds.
- `index.html` — semantic HTML shell defaulting `data-theme="dark"`.
- `src/styles/tokens.css` — Tailwind v4 entry + dark-first and light theme CSS custom properties, `:focus-visible` ring, and `prefers-reduced-motion` reset.
- `src/lib/contrast.ts` & `src/lib/contrast.test.ts` — pure WCAG 2.2 relative luminance & contrast ratio utilities + token-pair contrast verification test.
- `src/app/App.tsx` & `src/app/App.test.tsx` — accessible M0 foundation shell with live theme switcher (`dark` / `light`) so tokens, focus rings, landmarks, and axe checks exercise real DOM in both themes.
- `src/main.tsx` & `src/test/setup.ts` — React root mount and Testing Library `jest-dom` setup.
- `src/domain/.gitkeep`, `src/store/.gitkeep`, `src/persistence/.gitkeep`, `src/ui/.gitkeep`, `src/features/.gitkeep` — directory anchors matching the 7-layer architecture.
- `eslint.config.mjs` — ESLint 9 flat config with strict TypeScript rules, `jsx-a11y`, `react-hooks`, `simple-import-sort`, `no-explicit-any`, no `as` assertions in app code, and `eslint-plugin-boundaries` v7 policies.
- `.prettierrc.json` & `.prettierignore` — formatting rules.
- `commitlint.config.mjs`, `.husky/pre-commit`, `.husky/commit-msg` — Git hooks enforcing lint-staged and Conventional Commits.
- `src/lib/boundaries.test.ts` — programmatic ESLint boundary and commitlint policy tests.
- `playwright.config.ts` & `e2e/smoke.spec.ts` — Chromium + WebKit E2E and `@axe-core/playwright` WCAG 2.2 AA verification in dark and light themes.
- `lighthouserc.json`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, `.github/pull_request_template.md` — CI/CD quality gates and PR workflow templates.
- `LICENSE`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, `docs/adr/0001-*.md`..`0007-*.md`, `README.md`, `src/lib/docs-integrity.test.ts` — engineering documentation and ADRs 1–7 with automated integrity checks.

---

### Task 1: Project Scaffold, Strict TypeScript, Design Tokens & Contrast Verification

**Branch:** `chore/m0-scaffold-tokens`

**Files:**
- Create: `.gitignore`
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `tsconfig.app.json`
- Create: `tsconfig.node.json`
- Create: `vite.config.ts`
- Create: `vitest.config.ts`
- Create: `index.html`
- Create: `src/test/setup.ts`
- Create: `src/styles/tokens.css`
- Create: `src/lib/contrast.ts`
- Create: `src/lib/contrast.test.ts`
- Create: `src/app/App.tsx`
- Create: `src/app/App.test.tsx`
- Create: `src/main.tsx`
- Create: `src/domain/.gitkeep`
- Create: `src/store/.gitkeep`
- Create: `src/persistence/.gitkeep`
- Create: `src/ui/.gitkeep`
- Create: `src/features/.gitkeep`

**Interfaces:**
- Consumes: none (first task on `dev`, initialized from `main`).
- Produces:
  - `parseHexColor(hex: string): readonly [number, number, number]` in `src/lib/contrast.ts`
  - `relativeLuminance(rgb: readonly [number, number, number]): number` in `src/lib/contrast.ts`
  - `contrastRatio(hexA: string, hexB: string): number` in `src/lib/contrast.ts`
  - `extractThemeTokens(css: string, selector: ":root" | '[data-theme="light"]'): Record<string, string>` in `src/lib/contrast.ts`
  - `App(): React.JSX.Element` (named export) in `src/app/App.tsx`
  - npm scripts in `package.json`: `dev`, `build`, `preview`, `typecheck`, `test`, `test:coverage`

- [ ] **Step 1: Ensure `dev` exists on `origin` and create branch `chore/m0-scaffold-tokens` from `dev`**

Run:
```powershell
git checkout main
git pull origin main
git checkout -B dev
git push -u origin dev
git checkout -b chore/m0-scaffold-tokens
```
Expected: `dev` tracks `origin/dev`, and working tree switched to new branch `'chore/m0-scaffold-tokens'`.

- [ ] **Step 2: Create `.gitignore`, `package.json`, TypeScript configs, Vite/Vitest configs, `index.html`, `src/test/setup.ts`, and empty layer `.gitkeep` anchors**

Create `.gitignore`:
```gitignore
node_modules/
dist/
coverage/
playwright-report/
test-results/
.lighthouseci/
*.local
.DS_Store
Thumbs.db
```

Create `package.json`:
```json
{
  "name": "trackline",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "description": "Local-first, keyboard-driven issue & sprint tracker (React + TypeScript)",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview --port 4173 --strictPort",
    "typecheck": "tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.node.json",
    "test": "vitest run",
    "test:coverage": "vitest run --coverage"
  },
  "dependencies": {
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.3.5",
    "@testing-library/dom": "^10.0.0",
    "@testing-library/jest-dom": "^8.0.0",
    "@testing-library/react": "^16.3.3",
    "@testing-library/user-event": "^14.6.15",
    "@types/node": "^22.0.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^6.4.0",
    "@vitest/coverage-v8": "^5.1.2",
    "jsdom": "^31.3.0",
    "tailwindcss": "^4.3.5",
    "typescript": "~5.9.3",
    "vite": "^8.4.6",
    "vitest": "^5.1.2"
  }
}
```

Create `tsconfig.json`:
```json
{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" }
  ]
}
```

Create `tsconfig.app.json`:
```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
    "target": "ES2023",
    "useDefineForClassFields": true,
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "types": ["node"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true
  },
  "include": ["src"]
}
```

Create `tsconfig.node.json`:
```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.node.tsbuildinfo",
    "target": "ES2023",
    "lib": ["ES2023"],
    "types": ["node"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true
  },
  "include": ["vite.config.ts", "vitest.config.ts"]
}
```

Create `vite.config.ts`:
```ts
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
});
```

Create `vitest.config.ts`:
```ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/main.tsx", "src/test/**", "src/**/*.test.{ts,tsx}"],
      thresholds: {
        lines: 85,
        functions: 85,
        statements: 85,
        branches: 80,
      },
    },
  },
});
```

Create `index.html`:
```html
<!doctype html>
<html lang="en" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
      name="description"
      content="Trackline — local-first, keyboard-driven issue and sprint tracker."
    />
    <title>Trackline</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

Create `src/test/setup.ts`:
```ts
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
});
```

Create empty `.gitkeep` files in `src/domain/.gitkeep`, `src/store/.gitkeep`, `src/persistence/.gitkeep`, `src/ui/.gitkeep`, and `src/features/.gitkeep`.

- [ ] **Step 3: Install npm dependencies**

Run:
```powershell
npm install
```
Expected: `package-lock.json` generated with 0 `ERESOLVE` errors.

- [ ] **Step 4: Write failing tests for WCAG token contrast (`src/lib/contrast.test.ts`) and the accessible app shell (`src/app/App.test.tsx`)**

Create `src/lib/contrast.test.ts`:
```ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  contrastRatio,
  extractThemeTokens,
  parseHexColor,
  relativeLuminance,
} from "./contrast.ts";

const SURFACE_TOKENS = [
  "--color-bg-app",
  "--color-bg-surface",
  "--color-bg-elevated",
] as const;

const TEXT_TOKENS = [
  "--color-text-primary",
  "--color-text-secondary",
  "--color-text-muted",
  "--color-accent-text",
] as const;

describe("WCAG 2.2 contrast utilities", () => {
  it("computes exact 21:1 contrast for black and white", () => {
    expect(parseHexColor("#000000")).toEqual([0, 0, 0]);
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 5);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 2);
  });

  it("rejects malformed hex strings", () => {
    expect(() => parseHexColor("rgb(0,0,0)")).toThrow(/Invalid 6-digit hex/);
  });

  it("verifies every dark and light theme text token achieves >= 4.5:1 against every surface token", () => {
    const css = readFileSync(
      resolve(process.cwd(), "src/styles/tokens.css"),
      "utf8",
    );
    const darkTokens = extractThemeTokens(css, ":root");
    const lightTokens = extractThemeTokens(css, '[data-theme="light"]');

    for (const [themeName, tokens] of [
      ["dark", darkTokens],
      ["light", lightTokens],
    ] as const) {
      for (const surfaceKey of SURFACE_TOKENS) {
        const surfaceHex = tokens[surfaceKey];
        expect(surfaceHex, `${themeName} missing ${surfaceKey}`).toBeDefined();
        for (const textKey of TEXT_TOKENS) {
          const textHex = tokens[textKey];
          expect(textHex, `${themeName} missing ${textKey}`).toBeDefined();
          const ratio = contrastRatio(surfaceHex ?? "", textHex ?? "");
          expect(
            ratio,
            `${themeName}: ${textKey} (${textHex}) on ${surfaceKey} (${surfaceHex}) was ${ratio.toFixed(2)}:1 (< 4.5:1)`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
```

Create `src/app/App.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { App } from "./App.tsx";

describe("App foundation shell", () => {
  beforeEach(() => {
    document.documentElement.setAttribute("data-theme", "dark");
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

  it("toggles document data-theme between dark and light via keyboard/click", async () => {
    const user = userEvent.setup();
    render(<App />);

    const toggle = screen.getByRole("button", { name: /switch to light theme/i });
    await user.click(toggle);

    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(
      screen.getByRole("button", { name: /switch to dark theme/i }),
    ).toBeInTheDocument();
  });
});
```

- [ ] **Step 5: Run Vitest to verify tests fail (Red)**

Run:
```powershell
npm test
```
Expected: FAIL — `Cannot find module './contrast.ts'` and `Cannot find module './App.tsx'`.

- [ ] **Step 6: Implement `src/styles/tokens.css`, `src/lib/contrast.ts`, `src/app/App.tsx`, and `src/main.tsx`**

Create `src/styles/tokens.css`:
```css
@import "tailwindcss";

:root,
[data-theme="dark"] {
  color-scheme: dark;

  /* Surfaces */
  --color-bg-app: #0b0d10;
  --color-bg-surface: #12151b;
  --color-bg-elevated: #181c24;

  /* Borders */
  --color-border-subtle: #232936;
  --color-border-strong: #343d4f;

  /* Typography (>= 4.5:1 against all dark surfaces) */
  --color-text-primary: #f3f4f6;
  --color-text-secondary: #c4c9d4;
  --color-text-muted: #949ba8;

  /* Accent */
  --color-accent: #3b82f6;
  --color-accent-hover: #2563eb;
  --color-accent-text: #8ab4f8;
  --color-focus-ring: #60a5fa;

  /* Typography & density scale */
  --font-sans: "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
}

[data-theme="light"] {
  color-scheme: light;

  /* Surfaces */
  --color-bg-app: #ffffff;
  --color-bg-surface: #f8f9fb;
  --color-bg-elevated: #f1f3f7;

  /* Borders */
  --color-border-subtle: #dfe3ec;
  --color-border-strong: #c3cad8;

  /* Typography (>= 4.5:1 against all light surfaces) */
  --color-text-primary: #111318;
  --color-text-secondary: #373d49;
  --color-text-muted: #555d6d;

  /* Accent */
  --color-accent: #2563eb;
  --color-accent-hover: #1d4ed8;
  --color-accent-text: #1d4ed8;
  --color-focus-ring: #2563eb;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  background-color: var(--color-bg-app);
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
}

:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

Create `src/lib/contrast.ts`:
```ts
const HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{6})$/;

export function parseHexColor(hex: string): readonly [number, number, number] {
  const match = HEX_COLOR_PATTERN.exec(hex.trim());
  const digits = match?.[1];
  if (digits === undefined) {
    throw new Error(`Invalid 6-digit hex color: "${hex}"`);
  }
  const r = Number.parseInt(digits.slice(0, 2), 16);
  const g = Number.parseInt(digits.slice(2, 4), 16);
  const b = Number.parseInt(digits.slice(4, 6), 16);
  return [r, g, b] as const;
}

function channelToLinear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(
  rgb: readonly [number, number, number],
): number {
  const r = channelToLinear(rgb[0]);
  const g = channelToLinear(rgb[1]);
  const b = channelToLinear(rgb[2]);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(parseHexColor(hexA));
  const lumB = relativeLuminance(parseHexColor(hexB));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function extractThemeTokens(
  css: string,
  selector: ":root" | '[data-theme="light"]',
): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockRegex = new RegExp(`${escaped}[^{]*\\{([^}]*)\\}`, "m");
  const block = blockRegex.exec(css)?.[1];
  if (block === undefined) {
    return {};
  }

  const tokens: Record<string, string> = {};
  const declRegex = /(--color-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
  for (const match of block.matchAll(declRegex)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) {
      tokens[name] = value;
    }
  }
  return tokens;
}
```

Create `src/app/App.tsx`:
```tsx
import { type JSX, useState } from "react";

type Theme = "dark" | "light";

function readInitialTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light"
    ? "light"
    : "dark";
}

export function App(): JSX.Element {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);

  const nextTheme: Theme = theme === "dark" ? "light" : "dark";

  function handleToggleTheme(): void {
    document.documentElement.setAttribute("data-theme", nextTheme);
    setTheme(nextTheme);
  }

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
          onClick={handleToggleTheme}
          className="text-xs px-2.5 py-1 rounded cursor-pointer"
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
          aria-labelledby="workspace-ready-heading"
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
            <h2
              id="workspace-ready-heading"
              className="text-sm font-medium m-0"
            >
              Local-first issue workspace initialized
            </h2>
          </div>
          <p
            className="m-0 text-xs"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Keyboard-first sprint and issue tracking with instant local
            persistence and patch-based undo/redo.
          </p>
        </section>
      </main>
    </div>
  );
}
```

Create `src/main.tsx`:
```tsx
import "./styles/tokens.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app/App.tsx";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Root element #root was not found in index.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 7: Run tests with coverage, strict typecheck, and production build (Green)**

Run:
```powershell
npm run typecheck
npm run test:coverage
npm run build
```
Expected:
- `typecheck` exits 0 with zero errors.
- `test:coverage` passes 5/5 tests across `contrast.test.ts` and `App.test.tsx` and meets all V8 coverage thresholds.
- `build` outputs `dist/` cleanly.

- [ ] **Step 8: Commit, push branch, and open Pull Request #1 into `dev`**

Run:
```powershell
git add .gitignore package.json package-lock.json tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts vitest.config.ts index.html src/
git commit -m "chore(scaffold): initialize Vite React 19 strict TS workspace and WCAG tokens"
git push -u origin chore/m0-scaffold-tokens
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head chore/m0-scaffold-tokens --title "chore(scaffold): initialize Vite React 19 strict TS workspace and WCAG tokens" --body "## What`n- Scaffold Vite 8 + React 19 + strict TypeScript 5.9 workspace`n- Add dark-first and light theme CSS custom-property tokens`n- Add WCAG 2.2 AA contrast ratio unit verification across all surface/text token pairs`n`n## How to test`n- npm run typecheck`n- npm run test:coverage`n- npm run build"
```
Squash-merge PR #1 into `dev` before starting Task 2 from updated `dev`:
```powershell
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch
git checkout dev
git pull origin dev
```

---

### Task 2: Architectural Boundary Linting, Formatting, Bundle Budget & Git Hooks

**Branch:** `chore/m0-quality-gates`

**Files:**
- Modify: `package.json`
- Create: `eslint.config.mjs`
- Create: `.prettierrc.json`
- Create: `.prettierignore`
- Create: `.size-limit.json`
- Create: `commitlint.config.mjs`
- Create: `.husky/pre-commit`
- Create: `.husky/commit-msg`
- Create: `src/lib/boundaries.test.ts`

**Interfaces:**
- Consumes: `package.json`, `tsconfig.app.json`, `tsconfig.node.json`, and 7-layer `src/` directory layout from Task 1.
- Produces:
  - `eslint.config.mjs` exporting ESLint 9 flat config array enforcing `boundaries/dependencies`, `@typescript-eslint/no-explicit-any`, no `as` assertions in non-test code, `jsx-a11y`, `react-hooks`, `simple-import-sort`, and `consistent-type-imports`
  - npm scripts in `package.json`: `lint`, `format`, `format:check`, `size`, `prepare`
  - `.size-limit.json` enforcing `dist/assets/*.js` gzip ≤ `180 kB`
  - Husky hooks `.husky/pre-commit` and `.husky/commit-msg`

- [ ] **Step 1: Create branch `chore/m0-quality-gates` from `dev` and install lint, format, size-limit, and git-hook devDependencies**

Run:
```powershell
git checkout dev
git pull origin dev
git checkout -b chore/m0-quality-gates
npm install --save-dev eslint@^9.39.5 @eslint/js@^9.39.5 typescript-eslint@^8.79.0 eslint-plugin-boundaries@^7.4.5 eslint-import-resolver-typescript@^3.10.0 eslint-plugin-react-hooks@^7.1.1 eslint-plugin-jsx-a11y@^6.10.2 eslint-plugin-simple-import-sort@^14.0.0 eslint-config-prettier@^10.2.0 prettier@^3.5.3 size-limit@^14.3.0 @size-limit/file@^14.3.0 husky@^9.1.7 lint-staged@^15.5.0 @commitlint/cli@^21.3.0 @commitlint/config-conventional@^21.3.0
```
Expected: All packages install cleanly with zero peer dependency conflicts.

- [ ] **Step 2: Write failing architectural boundary & commitlint verification tests (`src/lib/boundaries.test.ts`)**

Create `src/lib/boundaries.test.ts`:
```ts
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import lintCommit from "@commitlint/lint";
import loadCommitConfig from "@commitlint/load";
import { ESLint } from "eslint";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("Architectural boundary rules & commit conventions", () => {
  let fixtureRoot = "";
  let eslint: ESLint;

  beforeAll(() => {
    const cacheBase = resolve(process.cwd(), "node_modules/.cache");
    mkdirSync(cacheBase, { recursive: true });
    fixtureRoot = mkdtempSync(join(cacheBase, "trackline-boundaries-"));
    const dirs = [
      "src/domain",
      "src/lib",
      "src/ui",
      "src/store",
      "src/persistence",
      "src/features/issues",
      "src/features/palette",
      "src/app",
    ];
    for (const dir of dirs) {
      mkdirSync(join(fixtureRoot, dir), { recursive: true });
    }

    writeFileSync(
      join(fixtureRoot, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2023",
          module: "ESNext",
          moduleResolution: "bundler",
          allowImportingTsExtensions: true,
          verbatimModuleSyntax: true,
          strict: true,
          noEmit: true,
        },
        include: ["src"],
      }),
    );

    writeFileSync(join(fixtureRoot, "src/domain/model.ts"), "export const X = 1;\n");
    writeFileSync(join(fixtureRoot, "src/lib/util.ts"), "export const U = 1;\n");
    writeFileSync(join(fixtureRoot, "src/ui/Button.ts"), "export const B = 1;\n");
    writeFileSync(join(fixtureRoot, "src/store/index.ts"), "export const S = 1;\n");
    writeFileSync(join(fixtureRoot, "src/persistence/db.ts"), "export const DB = 1;\n");
    writeFileSync(
      join(fixtureRoot, "src/features/issues/internal.ts"),
      "export const SECRET = 1;\n",
    );
    writeFileSync(
      join(fixtureRoot, "src/features/issues/index.ts"),
      'export { SECRET } from "./internal.ts";\n',
    );

    eslint = new ESLint({
      cwd: fixtureRoot,
      overrideConfigFile: resolve(process.cwd(), "eslint.config.mjs"),
    });
  });

  afterAll(() => {
    if (fixtureRoot !== "") {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });

  async function lintFile(relativePath: string, code: string): Promise<string[]> {
    const fullPath = join(fixtureRoot, relativePath);
    writeFileSync(fullPath, code);
    const results = await eslint.lintFiles([fullPath]);
    return results.flatMap((r) =>
      r.messages.map((m) => `${m.ruleId ?? "syntax"}: ${m.message}`),
    );
  }

  it("forbids domain from importing store, persistence, or react", async () => {
    const storeErrors = await lintFile(
      "src/domain/bad-store.ts",
      'import { S } from "../store/index.ts";\nexport const V = S;\n',
    );
    expect(storeErrors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(
      true,
    );

    const reactErrors = await lintFile(
      "src/domain/bad-react.ts",
      'import { useState } from "react";\nexport const H = useState;\n',
    );
    expect(reactErrors.some((e) => e.startsWith("no-restricted-imports:"))).toBe(
      true,
    );
  });

  it("forbids ui from importing features or store", async () => {
    const errors = await lintFile(
      "src/ui/BadWidget.ts",
      'import { SECRET } from "../features/issues/index.ts";\nexport const W = SECRET;\n',
    );
    expect(errors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(true);
  });

  it("forbids features from importing persistence directly", async () => {
    const errors = await lintFile(
      "src/features/palette/BadPersist.ts",
      'import { DB } from "../../persistence/db.ts";\nexport const P = DB;\n',
    );
    expect(errors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(true);
  });

  it("forbids cross-feature deep imports while allowing cross-feature index.ts imports", async () => {
    const deepErrors = await lintFile(
      "src/features/palette/DeepImport.ts",
      'import { SECRET } from "../issues/internal.ts";\nexport const D = SECRET;\n',
    );
    expect(deepErrors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(
      true,
    );

    const publicErrors = await lintFile(
      "src/features/palette/PublicImport.ts",
      'import { SECRET } from "../issues/index.ts";\nexport const OK = SECRET;\n',
    );
    expect(publicErrors).toEqual([]);
  });

  it("allows app composition root to wire store and persistence together", async () => {
    const appErrors = await lintFile(
      "src/app/wire.ts",
      'import { DB } from "../persistence/db.ts";\nimport { S } from "../store/index.ts";\n\nexport const WIRED = [DB, S];\n',
    );
    expect(appErrors).toEqual([]);
  });

  it("enforces Conventional Commits via commitlint config", async () => {
    const config = await loadCommitConfig(
      {},
      { file: resolve(process.cwd(), "commitlint.config.mjs") },
    );
    const valid = await lintCommit(
      "feat(issues): add keyboard reordering",
      config.rules,
    );
    const invalid = await lintCommit("wip stuff", config.rules);

    expect(valid.valid).toBe(true);
    expect(invalid.valid).toBe(false);
  });
});
```

- [ ] **Step 3: Run Vitest to verify `boundaries.test.ts` fails (Red)**

Run:
```powershell
npx vitest run src/lib/boundaries.test.ts
```
Expected: FAIL — `eslint.config.mjs` and `commitlint.config.mjs` do not exist yet.

- [ ] **Step 4: Create `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `.size-limit.json`, `commitlint.config.mjs`, update `package.json`, and configure Husky hooks**

Create `eslint.config.mjs`:
```js
import js from "@eslint/js";
import boundaries from "eslint-plugin-boundaries";
import eslintConfigPrettier from "eslint-config-prettier";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "node_modules/**",
      "playwright-report/**",
      "test-results/**",
      "eslint.config.mjs",
      "commitlint.config.mjs",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  jsxA11y.flatConfigs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
    plugins: {
      boundaries,
      "react-hooks": reactHooks,
      "simple-import-sort": simpleImportSort,
    },
    settings: {
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
        },
      },
      "boundaries/include": ["src/**/*"],
      "boundaries/elements": [
        { type: "app", pattern: "src/app", mode: "folder" },
        {
          type: "feature",
          pattern: "src/features/*",
          mode: "folder",
          capture: ["featureName"],
        },
        { type: "domain", pattern: "src/domain", mode: "folder" },
        { type: "store", pattern: "src/store", mode: "folder" },
        { type: "persistence", pattern: "src/persistence", mode: "folder" },
        { type: "ui", pattern: "src/ui", mode: "folder" },
        { type: "lib", pattern: "src/lib", mode: "folder" },
      ],
      "boundaries/files": [
        { pattern: "src/features/*/index.{ts,tsx}", category: "feature-entry" },
        { pattern: "src/**/*.test.{ts,tsx}", category: "test" },
      ],
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "ExportDefaultDeclaration",
          message: "Use named exports only (default exports are forbidden in src/).",
        },
      ],
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: [
            {
              allow: {
                to: { module: { origin: ["external", "core"] } },
              },
            },
            {
              from: { element: { type: "domain" } },
              allow: { to: { element: { type: "domain" } } },
            },
            {
              from: { element: { type: "lib" } },
              allow: { to: { element: { type: "lib" } } },
            },
            {
              from: { element: { type: "ui" } },
              allow: { to: { element: { types: ["ui", "lib"] } } },
            },
            {
              from: { element: { type: "store" } },
              allow: {
                to: { element: { types: ["store", "domain", "lib"] } },
              },
            },
            {
              from: { element: { type: "persistence" } },
              allow: {
                to: { element: { types: ["persistence", "domain", "lib"] } },
              },
            },
            {
              from: { element: { type: "feature" } },
              allow: {
                to: [
                  {
                    element: {
                      type: "feature",
                      captured: {
                        featureName: "{{ from.element.captured.featureName }}",
                      },
                    },
                  },
                  {
                    element: { type: "feature" },
                    file: { categories: "feature-entry" },
                  },
                  {
                    element: { types: ["domain", "store", "ui", "lib"] },
                  },
                ],
              },
            },
            {
              from: { element: { type: "app" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "app",
                      "feature",
                      "domain",
                      "store",
                      "persistence",
                      "ui",
                      "lib",
                    ],
                  },
                },
              },
            },
            {
              disallow: { to: { file: { categories: "test" } } },
              message: "Production modules must never import test files.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "react", message: "domain/ must remain pure TypeScript." },
            { name: "react-dom", message: "domain/ must remain pure TypeScript." },
            { name: "zustand", message: "domain/ must not depend on store libraries." },
            { name: "dexie", message: "domain/ must not depend on persistence libraries." },
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.test.{ts,tsx}", "e2e/**/*.ts"],
    rules: {
      "@typescript-eslint/consistent-type-assertions": "off",
      "boundaries/dependencies": "off",
    },
  },
  {
    files: ["vite.config.ts", "vitest.config.ts", "playwright.config.ts"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
  eslintConfigPrettier,
);
```

Create `.prettierrc.json`:
```json
{
  "semi": true,
  "singleQuote": false,
  "trailingComma": "all",
  "printWidth": 88
}
```

Create `.prettierignore`:
```gitignore
dist
coverage
node_modules
package-lock.json
playwright-report
test-results
docs/superpowers
```

Create `.size-limit.json`:
```json
[
  {
    "name": "Initial JS bundle (gzip)",
    "path": "dist/assets/*.js",
    "gzip": true,
    "limit": "180 kB"
  }
]
```

Create `commitlint.config.mjs`:
```js
export default {
  extends: ["@commitlint/config-conventional"],
};
```

Update `package.json` scripts and add `"lint-staged"` configuration:
```json
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview --port 4173 --strictPort",
    "typecheck": "tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.node.json",
    "lint": "eslint . --max-warnings=0",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "test": "vitest run",
    "test:coverage": "vitest run --coverage",
    "size": "size-limit",
    "prepare": "husky"
  },
  "lint-staged": {
    "*.{ts,tsx,mjs}": [
      "prettier --write",
      "eslint --max-warnings=0"
    ],
    "*.{json,css,md,yml,yaml,html}": [
      "prettier --write"
    ]
  },
```

Initialize Husky and write `.husky/pre-commit` and `.husky/commit-msg`:
```powershell
npx husky init
```

Write `.husky/pre-commit`:
```sh
npx lint-staged
```

Write `.husky/commit-msg`:
```sh
npx --no -- commitlint --edit "$1"
```

- [ ] **Step 5: Format files and verify all quality gates pass (Green)**

Run:
```powershell
npm run format
npm run format:check
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npm run size
```
Expected:
- `format:check` passes cleanly.
- `lint` exits 0 with 0 warnings.
- `test:coverage` passes all tests including `src/lib/boundaries.test.ts` (11/11 tests green).
- `size` reports initial gzipped JS bundle well under `180 kB` (expected ~60 kB).

- [ ] **Step 6: Commit (exercising Husky pre-commit + commitlint hooks), push, and open Pull Request #2 into `dev`**

Run:
```powershell
git add package.json package-lock.json eslint.config.mjs .prettierrc.json .prettierignore .size-limit.json commitlint.config.mjs .husky/ src/
git commit -m "chore(quality): enforce architectural boundaries, lint, bundle budget, and git hooks"
git push -u origin chore/m0-quality-gates
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head chore/m0-quality-gates --title "chore(quality): enforce architectural boundaries, lint, bundle budget, and git hooks" --body "## What`n- Add ESLint 9 strict type-checked flat config + eslint-plugin-boundaries 7-layer policies`n- Add programmatic Vitest verification for boundary rules and Conventional Commits`n- Add Prettier, size-limit (180 kB gzip budget), Husky, lint-staged, and commitlint`n`n## How to test`n- npm run lint`n- npm run format:check`n- npm run test:coverage`n- npm run build && npm run size"
```
Squash-merge PR #2 into `dev` once checks pass:
```powershell
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch
git checkout dev
git pull origin dev
```

---

### Task 3: Playwright E2E + Axe Accessibility Harness & GitHub Actions CI Pipeline

**Branch:** `chore/m0-ci-e2e`

**Files:**
- Modify: `package.json`
- Modify: `tsconfig.node.json`
- Create: `playwright.config.ts`
- Create: `e2e/smoke.spec.ts`
- Create: `lighthouserc.json`
- Create: `.github/workflows/ci.yml`
- Create: `.github/dependabot.yml`
- Create: `.github/pull_request_template.md`

**Interfaces:**
- Consumes: `npm run build` and `npm run preview` (`http://localhost:4173`) from Task 1, plus `npm run lint`, `npm run format:check`, and `npm run size` from Task 2.
- Produces:
  - `npm run e2e` running Playwright across `chromium` and `webkit` with `@axe-core/playwright` WCAG 2.2 AA checks
  - `.github/workflows/ci.yml` with parallel jobs: `typecheck`, `lint`, `test`, `build`, `e2e`
  - `lighthouserc.json` asserting `>= 0.95` scores and `largest-contentful-paint < 1500`

- [ ] **Step 1: Create branch `chore/m0-ci-e2e` from `dev` and install Playwright + axe-core**

Run:
```powershell
git checkout dev
git pull origin dev
git checkout -b chore/m0-ci-e2e
npm install --save-dev @playwright/test@^1.66.1 @axe-core/playwright@^4.14.1
npx playwright install chromium webkit
```
Expected: `@playwright/test` and `@axe-core/playwright` installed; Chromium and WebKit browser binaries downloaded.

- [ ] **Step 2: Configure `playwright.config.ts`, update `tsconfig.node.json` and `package.json`, and create `e2e/smoke.spec.ts`**

Create `playwright.config.ts`:
```ts
import { defineConfig, devices } from "@playwright/test";

const isCI = Boolean(process.env["CI"]);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  ...(isCI ? { workers: 2 } : {}),
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
  ],
  webServer: {
    command: "npm run preview",
    url: "http://localhost:4173",
    reuseExistingServer: !isCI,
    timeout: 60_000,
  },
});
```

Update `tsconfig.node.json` `"include"` to cover `playwright.config.ts` and `e2e`:
```json
  "include": ["vite.config.ts", "vitest.config.ts", "playwright.config.ts", "e2e"]
```

Add `"e2e": "playwright test"` to `package.json` scripts:
```json
    "size": "size-limit",
    "e2e": "playwright test",
    "prepare": "husky"
```

Create `e2e/smoke.spec.ts`:
```ts
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.describe("M0 accessibility & keyboard smoke checks", () => {
  test("passes WCAG 2.2 AA axe checks in both dark and light themes and shows keyboard focus ring", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Trackline" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    const darkResults = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .analyze();
    expect(darkResults.violations).toEqual([]);

    await page.keyboard.press("Tab");
    const toggleButton = page.getByRole("button", {
      name: /switch to light theme/i,
    });
    await expect(toggleButton).toBeFocused();

    const outlineStyle = await toggleButton.evaluate(
      (el) => window.getComputedStyle(el).outlineStyle,
    );
    expect(outlineStyle).not.toBe("none");

    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    const lightResults = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .analyze();
    expect(lightResults.violations).toEqual([]);
  });

  test("honors prefers-reduced-motion media preference", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    const duration = await page
      .getByRole("button", { name: /switch to light theme/i })
      .evaluate((el) => window.getComputedStyle(el).transitionDuration);
    expect(parseFloat(duration)).toBeLessThanOrEqual(0.001);
  });
});
```

- [ ] **Step 3: Create `lighthouserc.json`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, and `.github/pull_request_template.md`**

Create `lighthouserc.json`:
```json
{
  "ci": {
    "collect": {
      "staticDistDir": "./dist",
      "numberOfRuns": 3
    },
    "assert": {
      "assertions": {
        "categories:performance": ["error", { "minScore": 0.95 }],
        "categories:accessibility": ["error", { "minScore": 0.95 }],
        "categories:best-practices": ["error", { "minScore": 0.95 }],
        "largest-contentful-paint": ["error", { "maxNumericValue": 1500 }]
      }
    },
    "upload": {
      "target": "filesystem",
      "outputDir": "./.lighthouseci"
    }
  }
}
```

Create `.github/workflows/ci.yml`:
```yaml
name: CI

on:
  push:
    branches: [main, dev]
  pull_request:
    branches: [main, dev]

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  typecheck:
    name: Typecheck
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run typecheck

  lint:
    name: Lint & Format
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run format:check

  test:
    name: Unit, Integration & Component Tests
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run test:coverage

  build:
    name: Build, Bundle Budget & Lighthouse CI
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run build
      - run: npm run size
      - run: npx @lhci/cli@0.15.x autorun

  e2e:
    name: Playwright E2E & Axe A11y
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npx playwright install --with-deps chromium webkit
      - run: npm run build
      - run: npm run e2e
      - uses: actions/upload-artifact@v4
        if: ${{ !cancelled() && failure() }}
        with:
          name: playwright-report
          path: |
            playwright-report/
            test-results/
          retention-days: 7
```

Create `.github/dependabot.yml`:
```yaml
version: 2
updates:
  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
    groups:
      npm-dependencies:
        patterns:
          - "*"

  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
    groups:
      actions:
        patterns:
          - "*"
```

Create `.github/pull_request_template.md`:
```markdown
## What

<!-- Brief summary of the changes introduced in this PR -->

## Why

<!-- Problem solved, milestone task reference, or user impact -->

## How to test

- [ ] `npm run typecheck`
- [ ] `npm run lint && npm run format:check`
- [ ] `npm run test:coverage`
- [ ] `npm run build && npm run size`
- [ ] `npm run e2e`

## Screenshots or GIF

<!-- Attach UI screenshots, GIFs, or N/A for non-visual changes -->

## Checklist

- [ ] Automated tests added or updated (TDD for `domain/`, `store/`, `persistence/`)
- [ ] Accessibility verified (keyboard navigation, focus rings, 0 axe violations)
- [ ] Bundle size budget (`<= 180 kB` gzip) respected
- [ ] ADR added in `docs/adr/` if an architectural decision was introduced
```

- [ ] **Step 4: Format and run full local verification including Chromium + WebKit E2E + axe**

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
Expected: All commands exit 0; Playwright passes 4/4 tests (2 specs × 2 browsers: Chromium + WebKit) with 0 axe violations.

- [ ] **Step 5: Commit, push branch, open Pull Request #3 into `dev`, and verify GitHub Actions CI passes**

Run:
```powershell
git add package.json package-lock.json tsconfig.node.json playwright.config.ts e2e/ lighthouserc.json .github/
git commit -m "chore(ci): add Playwright axe E2E harness, Lighthouse budget, and GitHub Actions CI"
git push -u origin chore/m0-ci-e2e
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head chore/m0-ci-e2e --title "chore(ci): add Playwright axe E2E harness, Lighthouse budget, and GitHub Actions CI" --body "## What`n- Add Playwright Chromium + WebKit E2E suite with @axe-core/playwright WCAG 2.2 AA assertions in dark & light themes`n- Add GitHub Actions CI workflow (typecheck, lint, test, build + size-limit + Lighthouse CI, e2e)`n- Add Dependabot config and PR template`n`n## How to test`n- npm run build && npm run e2e"
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
```
Expected: All 5 GitHub Actions CI checks (`Typecheck`, `Lint & Format`, `Unit, Integration & Component Tests`, `Build, Bundle Budget & Lighthouse CI`, `Playwright E2E & Axe A11y`) turn green! Then squash-merge PR #3 into `dev`:
```powershell
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch
git checkout dev
git pull origin dev
```

---

### Task 4: Initial Documentation & Architecture Decision Records (ADRs 0001–0007)

**Branch:** `docs/m0-foundation-docs`

**Files:**
- Create: `LICENSE`
- Create: `CONTRIBUTING.md`
- Create: `docs/ARCHITECTURE.md`
- Create: `docs/adr/0001-feature-sliced-boundaries.md`
- Create: `docs/adr/0002-zustand-command-layer.md`
- Create: `docs/adr/0003-immer-patches-undo-persistence-sync.md`
- Create: `docs/adr/0004-dexie-write-behind-persistence.md`
- Create: `docs/adr/0005-tanstack-router-typed-url-filters.md`
- Create: `docs/adr/0006-npm-package-manager.md`
- Create: `docs/adr/0007-testing-strategy.md`
- Create: `README.md`
- Create: `src/lib/docs-integrity.test.ts`

**Interfaces:**
- Consumes: quality scripts and CI workflow URLs from Tasks 1–3.
- Produces: complete M0 repository documentation (`LICENSE`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, ADRs `0001`–`0007`, `README.md`) verified against broken relative links or missing ADR sections by `src/lib/docs-integrity.test.ts`.

- [ ] **Step 1: Create branch `docs/m0-foundation-docs` from `dev` and write failing documentation integrity test (`src/lib/docs-integrity.test.ts`)**

Run:
```powershell
git checkout dev
git pull origin dev
git checkout -b docs/m0-foundation-docs
```

Create `src/lib/docs-integrity.test.ts`:
```ts
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const EXPECTED_ADRS = [
  "0001-feature-sliced-boundaries.md",
  "0002-zustand-command-layer.md",
  "0003-immer-patches-undo-persistence-sync.md",
  "0004-dexie-write-behind-persistence.md",
  "0005-tanstack-router-typed-url-filters.md",
  "0006-npm-package-manager.md",
  "0007-testing-strategy.md",
] as const;

describe("Repository documentation & ADR integrity", () => {
  it("contains LICENSE, CONTRIBUTING.md, docs/ARCHITECTURE.md, and README.md", () => {
    for (const file of [
      "LICENSE",
      "CONTRIBUTING.md",
      "docs/ARCHITECTURE.md",
      "README.md",
    ]) {
      expect(existsSync(resolve(process.cwd(), file)), `${file} missing`).toBe(
        true,
      );
    }
  });

  it("includes ADRs 0001 through 0007 with Context, Decision, and Consequences sections", () => {
    for (const adr of EXPECTED_ADRS) {
      const fullPath = resolve(process.cwd(), "docs/adr", adr);
      expect(existsSync(fullPath), `${adr} missing`).toBe(true);
      const content = readFileSync(fullPath, "utf8");
      expect(content, `${adr} missing ## Context`).toContain("## Context");
      expect(content, `${adr} missing ## Decision`).toContain("## Decision");
      expect(content, `${adr} missing ## Consequences`).toContain(
        "## Consequences",
      );
    }
  });

  it("has no broken relative markdown file links in README.md", () => {
    const readmePath = resolve(process.cwd(), "README.md");
    const readme = readFileSync(readmePath, "utf8");
    const linkPattern = /\]\((?!https?:\/\/|#|mailto:)([^)]+)\)/g;

    for (const match of readme.matchAll(linkPattern)) {
      const rawTarget = match[1]?.split("#")[0];
      if (rawTarget !== undefined && rawTarget.length > 0) {
        const resolved = resolve(dirname(readmePath), rawTarget);
        expect(
          existsSync(resolved),
          `Broken relative link in README.md: ${rawTarget}`,
        ).toBe(true);
      }
    }
  });
});
```

- [ ] **Step 2: Run Vitest to verify `docs-integrity.test.ts` fails (Red)**

Run:
```powershell
npx vitest run src/lib/docs-integrity.test.ts
```
Expected: FAIL — `LICENSE missing`.

- [ ] **Step 3: Write `LICENSE`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, ADRs `0001`–`0007`, and `README.md`**

Create `LICENSE`:
```text
MIT License

Copyright (c) 2026 Yusif Nuruzada

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Create `CONTRIBUTING.md`:
```markdown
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
```

Create `docs/ARCHITECTURE.md`:
```markdown
# Trackline Architecture

## Layer Topology & Enforced Boundaries

Trackline organizes `src/` into seven architectural layers enforced at lint time by `eslint-plugin-boundaries` (`eslint.config.mjs`) and tested in `src/lib/boundaries.test.ts`:

| Layer | Responsibility | Allowed Internal Dependencies |
|---|---|---|
| `src/domain` | Pure TypeScript entities, branded IDs, Zod schemas, `Result`, commands, fractional ordering | `domain` only (no React, Zustand, or Dexie) |
| `src/lib` | Generic, framework-agnostic utilities | `lib` only |
| `src/ui` | Shared accessible Radix-based UI primitives | `ui`, `lib` |
| `src/store` | Zustand store, `dispatch` pipeline, patch-based undo/redo history | `store`, `domain`, `lib` |
| `src/persistence` | Dexie IndexedDB schema, migrations, 300 ms write-behind queue, `BroadcastChannel` tab sync | `persistence`, `domain`, `lib` |
| `src/features/*` | User-facing vertical slices (`issues`, `filters`, `palette`, `shortcuts`, `settings`) | Own feature, other features **via `index.ts` only**, `domain`, `store`, `ui`, `lib` |
| `src/app` | Composition root: router, providers, error boundaries, wiring `store` to `persistence` | All layers |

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
```

Create `docs/adr/0001-feature-sliced-boundaries.md`:
```markdown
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
```

Create `docs/adr/0002-zustand-command-layer.md`:
```markdown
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
```

Create `docs/adr/0003-immer-patches-undo-persistence-sync.md`:
```markdown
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
```

Create `docs/adr/0004-dexie-write-behind-persistence.md`:
```markdown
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
```

Create `docs/adr/0005-tanstack-router-typed-url-filters.md`:
```markdown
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
```

Create `docs/adr/0006-npm-package-manager.md`:
```markdown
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
```

Create `docs/adr/0007-testing-strategy.md`:
```markdown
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
```

Create `README.md`:
```markdown
# Trackline

[![CI](https://github.com/NY741/trackline/actions/workflows/ci.yml/badge.svg)](https://github.com/NY741/trackline/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Local-first, keyboard-driven issue & sprint tracker** built with React 19 and strict TypeScript — featuring a 10,000-row virtualized list view, accessible drag-and-drop Kanban board, `Cmd+K` command palette, patch-based universal undo/redo, typed URL filter state, and resilient IndexedDB persistence.

> **Project status:** Milestone 0 (`M0 Foundation`) complete — strict TypeScript, WCAG 2.2 AA token verification, enforced 7-layer `eslint-plugin-boundaries` architecture, Playwright + axe-core CI, and ADRs 0001–0007 are live. Follow implementation progress in [2026-12-29-trackline-design.md](./docs/superpowers/specs/2026-12-29-trackline-design.md).

---

## Engineering Highlights

- **Command Layer & Patch-Based Undo/Redo:** Every mutation flows through pure TypeScript commands (`src/domain/`) and Immer `produceWithPatches`, powering a 100-step undo/redo stack (with text coalescing and batch support), dirty-ID persistence tracking, and cross-tab sync from a single diff mechanism ([ADR 0002](./docs/adr/0002-zustand-command-layer.md), [ADR 0003](./docs/adr/0003-immer-patches-undo-persistence-sync.md)).
- **Enforced Feature-Sliced Architecture:** Seven layers (`app`, `features/*`, `domain`, `store`, `persistence`, `ui`, `lib`) guarded at compile/lint time by `eslint-plugin-boundaries` and programmatic Vitest boundary tests ([ADR 0001](./docs/adr/0001-feature-sliced-boundaries.md), [Architecture Guide](./docs/ARCHITECTURE.md)).
- **Local-First Write-Behind Persistence:** In-memory Zustand state serves the UI synchronously while Dexie batches IndexedDB writes every 300 ms, syncs open tabs via `BroadcastChannel`, and degrades gracefully under storage quota or private-mode restrictions ([ADR 0004](./docs/adr/0004-dexie-write-behind-persistence.md)).
- **Typed URL-Only Filter State:** TanStack Router + Zod keep filters, search, and sorting exclusively in the URL so deep links and browser history never drift ([ADR 0005](./docs/adr/0005-tanstack-router-typed-url-filters.md)).
- **Automated Quality Budgets:** WCAG 2.2 AA token contrast unit tests, Playwright Chromium + WebKit + `@axe-core/playwright` zero-violation checks, `size-limit` (`<= 180 kB` gzip initial JS), and Lighthouse CI (`>= 95` scores) run on every Pull Request ([ADR 0007](./docs/adr/0007-testing-strategy.md)).

## Architecture Overview

```mermaid
flowchart LR
  UI["features/* (React 19)"] -->|"dispatch(command, payload)"| Store["store (Zustand + Immer)"]
  Store -->|"produceWithPatches"| Domain["domain (pure TS commands)"]
  Store -->|"patches / inversePatches"| History["history (undo/redo)"]
  Store -->|"dirty entity IDs"| Persist["persistence (Dexie write-behind)"]
  Persist --> IDB[("IndexedDB")]
  Persist <-->|"BroadcastChannel"| Tabs["Sibling Tabs"]
  URL["URL Search Params (TanStack Router)"] -->|"Zod-validated filters"| UI
```

## Planned Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd/Ctrl + K` | Open command palette |
| `C` | Create issue |
| `/` | Focus search |
| `J` / `K` (`↓` / `↑`) | Move focus to next / previous issue |
| `[` / `]` (`←` / `→`) | Move focus to previous / next board column |
| `Enter` / `E` | Open focused issue panel |
| `X` / `Shift + X` | Toggle selection / range-select issues |
| `S` / `P` / `A` / `L` | Set status, priority, assignee, or label |
| `G` then `B` / `L` / `S` | Navigate to Board, List, or Settings |
| `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` | Undo / Redo |
| `?` | Open keyboard shortcut reference |

## Getting Started

```bash
npm ci
npm run dev
```

### Quality & Test Scripts

| Command | Description |
|---|---|
| `npm run typecheck` | Strict TypeScript check (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no `any`) |
| `npm run lint` | ESLint 9 strict type-checked + architectural boundaries (`--max-warnings=0`) |
| `npm run format:check` | Prettier formatting check |
| `npm run test:coverage` | Vitest unit/component suite with V8 coverage thresholds |
| `npm run build && npm run size` | Production build + `size-limit` (`<= 180 kB` gzip budget) |
| `npm run e2e` | Playwright E2E + `@axe-core/playwright` WCAG 2.2 AA audit (Chromium & WebKit) |

## Architecture Decision Records

1. [ADR 0001 — Feature-Sliced Structure with Enforced Layer Boundaries](./docs/adr/0001-feature-sliced-boundaries.md)
2. [ADR 0002 — Zustand Store with Explicit Command Layer](./docs/adr/0002-zustand-command-layer.md)
3. [ADR 0003 — Immer Patches for Undo/Redo, Persistence Diffs, and Multi-Tab Sync](./docs/adr/0003-immer-patches-undo-persistence-sync.md)
4. [ADR 0004 — Dexie/IndexedDB Write-Behind Persistence](./docs/adr/0004-dexie-write-behind-persistence.md)
5. [ADR 0005 — TanStack Router with Typed, URL-Only Filter State](./docs/adr/0005-tanstack-router-typed-url-filters.md)
6. [ADR 0006 — npm as Package Manager](./docs/adr/0006-npm-package-manager.md)
7. [ADR 0007 — Layered Testing Strategy](./docs/adr/0007-testing-strategy.md)

## Contributing & License

See [CONTRIBUTING.md](./CONTRIBUTING.md). Released under the [MIT License](./LICENSE).
```

- [ ] **Step 4: Format and run full verification suite (Green)**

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
Expected: All checks exit 0, including `src/lib/docs-integrity.test.ts` verifying every ADR and relative link in `README.md`.

- [ ] **Step 5: Commit, push branch, open Pull Request #4 into `dev`, squash-merge, and promote `dev → main` for `v0.1.0`**

Run:
```powershell
git add LICENSE CONTRIBUTING.md README.md docs/ARCHITECTURE.md docs/adr/ src/lib/docs-integrity.test.ts
git commit -m "docs(foundation): add architecture guide, ADRs 0001-0007, README, and contributing guide"
git push -u origin docs/m0-foundation-docs
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base dev --head docs/m0-foundation-docs --title "docs(foundation): add architecture guide, ADRs 0001-0007, README, and contributing guide" --body "## What`n- Add MIT LICENSE, CONTRIBUTING.md, docs/ARCHITECTURE.md, and engineering README.md`n- Record initial ADRs 0001 through 0007`n- Add docs-integrity Vitest check ensuring ADR sections and README links never rot`n`n## How to test`n- npm run test:coverage`n- npm run lint && npm run format:check"
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --squash --delete-branch

# Milestone M0 Release PR: dev -> main (merge commit to preserve branch ancestry)
& "C:\Program Files\GitHub CLI\gh.exe" pr create --base main --head dev --title "chore(release): v0.1.0 — M0 Foundation" --body "## Milestone M0 Foundation`nPromotes verified M0 scaffold, WCAG tokens, enforced architectural boundaries, Playwright + axe CI, and ADRs 0001-0007 from dev to main."
& "C:\Program Files\GitHub CLI\gh.exe" pr checks --watch
& "C:\Program Files\GitHub CLI\gh.exe" pr merge --merge
git checkout main
git pull origin main
git tag -a v0.1.0 -m "v0.1.0 — M0 Foundation"
git push origin v0.1.0
git checkout dev
git pull origin dev
```
Expected: `M0 Foundation` lands via 4 squash-merged task PRs into `dev`, followed by 1 milestone release PR (`dev → main`) tagged `v0.1.0` — ready for Vercel import and GitHub branch protection on `main` and `dev` before starting `M1 Domain & Store`.
