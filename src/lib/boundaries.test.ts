import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import lintCommit from "@commitlint/lint";
import loadCommitConfig from "@commitlint/load";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("Architectural boundary rules & commit conventions", () => {
  let fixtureRoot = "";
  let eslint: ESLint;

  beforeAll(async () => {
    fixtureRoot = mkdtempSync(join(tmpdir(), "trackline-boundaries-"));
    const dirs = [
      "src/domain",
      "src/lib",
      "src/ui",
      "src/store",
      "src/persistence",
      "src/features/issues",
      "src/features/palette",
      "src/app",
      "src/test",
    ];
    for (const dir of dirs) {
      mkdirSync(join(fixtureRoot, dir), { recursive: true });
    }

    writeFileSync(join(fixtureRoot, "src/domain/model.ts"), "export const X = 1;\n");
    writeFileSync(join(fixtureRoot, "src/lib/util.ts"), "export const U = 1;\n");
    writeFileSync(join(fixtureRoot, "src/ui/Button.ts"), "export const B = 1;\n");
    writeFileSync(join(fixtureRoot, "src/store/index.ts"), "export const S = 1;\n");
    writeFileSync(join(fixtureRoot, "src/persistence/db.ts"), "export const DB = 1;\n");
    writeFileSync(
      join(fixtureRoot, "src/app/App.test.ts"),
      "export const TEST_HELPER = 1;\n",
    );
    writeFileSync(
      join(fixtureRoot, "src/test/setup.ts"),
      "export const TEST_SETUP = 1;\n",
    );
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
      overrideConfig: [
        tseslint.configs.disableTypeChecked,
        {
          settings: {
            "boundaries/root-path": fixtureRoot,
          },
        },
      ],
    });

    await eslint.lintFiles([join(fixtureRoot, "src/domain/model.ts")]);
  }, 30_000);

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
    expect(reactErrors.some((e) => e.startsWith("no-restricted-imports:"))).toBe(true);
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
    expect(deepErrors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(true);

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

  it("forbids colocated production files and main entry from importing test files", async () => {
    const colocatedErrors = await lintFile(
      "src/app/BadColocated.ts",
      'import { TEST_HELPER } from "./App.test.ts";\nexport const C = TEST_HELPER;\n',
    );
    expect(colocatedErrors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(
      true,
    );

    const setupErrors = await lintFile(
      "src/app/BadSetup.ts",
      'import { TEST_SETUP } from "../test/setup.ts";\nexport const ST = TEST_SETUP;\n',
    );
    expect(setupErrors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(
      true,
    );

    const entryErrors = await lintFile(
      "src/main.ts",
      'import { TEST_HELPER } from "./app/App.test.ts";\nexport const M = TEST_HELPER;\n',
    );
    expect(entryErrors.some((e) => e.startsWith("boundaries/dependencies:"))).toBe(
      true,
    );
  });

  it("forbids domain from importing restricted package subpaths or dynamic imports", async () => {
    const subpathErrors = await lintFile(
      "src/domain/bad-subpath.ts",
      'import { createStore } from "zustand/vanilla";\nexport const ZS = createStore;\n',
    );
    expect(subpathErrors.some((e) => e.startsWith("no-restricted-imports:"))).toBe(
      true,
    );

    const dynamicErrors = await lintFile(
      "src/domain/bad-dynamic.ts",
      'export const loadReact = () => import("react");\n',
    );
    expect(dynamicErrors.some((e) => e.startsWith("no-restricted-syntax:"))).toBe(true);
  });

  it("scopes size-limit initial JS budget strictly to entry chunks rather than lazy chunks", () => {
    const raw = readFileSync(resolve(process.cwd(), ".size-limit.json"), "utf8");
    const parsed = JSON.parse(raw) as { path: string }[];
    expect(parsed[0]?.path).toBe("dist/assets/entry-*.js");
  });

  it("allows branded-id type assertions only in src/domain/ids.ts and forbids them elsewhere", async () => {
    const allowedIdsErrors = await lintFile(
      "src/domain/ids.ts",
      'export type IssueId = string & { readonly __brand: "IssueId" };\nexport function brand(raw: string): IssueId {\n  return raw as IssueId;\n}\n',
    );
    expect(allowedIdsErrors).toEqual([]);

    const forbiddenDomainCastErrors = await lintFile(
      "src/domain/bad-cast.ts",
      'export const BAD = "x" as string;\n',
    );
    expect(
      forbiddenDomainCastErrors.some((e) =>
        e.startsWith("@typescript-eslint/consistent-type-assertions:"),
      ),
    ).toBe(true);
  });
});
