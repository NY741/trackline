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
      ".superpowers/**",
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
        { type: "app", pattern: "src/app" },
        {
          type: "feature",
          pattern: "src/features/*",
          capture: ["featureName"],
        },
        { type: "domain", pattern: "src/domain" },
        { type: "store", pattern: "src/store" },
        { type: "persistence", pattern: "src/persistence" },
        { type: "ui", pattern: "src/ui" },
        { type: "lib", pattern: "src/lib" },
        { type: "test-support", pattern: "src/test" },
      ],
      "boundaries/files": [
        { pattern: "src/main.{ts,tsx}", category: "entry" },
        { pattern: "src/styles/**", category: "style" },
        { pattern: "src/features/*/index.{ts,tsx}", category: "feature-entry" },
        { pattern: "src/**/*.test.{ts,tsx}", category: "test" },
        { pattern: "src/test/**", category: "test" },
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
          checkInternals: true,
          checkUnknownLocals: true,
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
              from: { file: { categories: "entry" } },
              allow: {
                to: [
                  {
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
                  { file: { categories: "style" } },
                ],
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
          patterns: [
            {
              group: [
                "react",
                "react/*",
                "react-dom",
                "react-dom/*",
                "zustand",
                "zustand/*",
                "dexie",
                "dexie/*",
              ],
              message:
                "domain/ must remain pure TypeScript without React, store, or persistence dependencies.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "ExportDefaultDeclaration",
          message: "Use named exports only (default exports are forbidden in src/).",
        },
        {
          selector:
            "ImportExpression[source.value=/^(react|react-dom|zustand|dexie)(\\/|$)/]",
          message:
            "Dynamic imports of React, store, or persistence packages are forbidden in domain/.",
        },
      ],
    },
  },
  {
    files: ["src/domain/ids.ts"],
    rules: {
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        {
          assertionStyle: "as",
          objectLiteralTypeAssertions: "never",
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
