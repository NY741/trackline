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
      expect(existsSync(resolve(process.cwd(), file)), `${file} missing`).toBe(true);
    }
  });

  it("includes ADRs 0001 through 0007 with Context, Decision, and Consequences sections", () => {
    for (const adr of EXPECTED_ADRS) {
      const fullPath = resolve(process.cwd(), "docs/adr", adr);
      expect(existsSync(fullPath), `${adr} missing`).toBe(true);
      const content = readFileSync(fullPath, "utf8");
      expect(content, `${adr} missing ## Context`).toContain("## Context");
      expect(content, `${adr} missing ## Decision`).toContain("## Decision");
      expect(content, `${adr} missing ## Consequences`).toContain("## Consequences");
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
