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

  it("rejects malformed hex strings and returns empty record when selector is absent", () => {
    expect(() => parseHexColor("rgb(0,0,0)")).toThrow(/Invalid 6-digit hex/);
    expect(extractThemeTokens("body { color: red; }", ":root")).toEqual({});
  });

  it("verifies every dark and light theme text token achieves >= 4.5:1 against every surface token", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles/tokens.css"), "utf8");
    const darkTokens = extractThemeTokens(css, ":root");
    const lightTokens = extractThemeTokens(css, '[data-theme="light"]');

    for (const [themeName, tokens] of [
      ["dark", darkTokens],
      ["light", lightTokens],
    ] as const) {
      for (const surfaceKey of SURFACE_TOKENS) {
        const surfaceHex = tokens[surfaceKey];
        if (surfaceHex === undefined) {
          throw new Error(`${themeName} missing ${surfaceKey}`);
        }
        for (const textKey of TEXT_TOKENS) {
          const textHex = tokens[textKey];
          if (textHex === undefined) {
            throw new Error(`${themeName} missing ${textKey}`);
          }
          const ratio = contrastRatio(surfaceHex, textHex);
          expect(
            ratio,
            `${themeName}: ${textKey} (${textHex}) on ${surfaceKey} (${surfaceHex}) was ${ratio.toFixed(2)}:1 (< 4.5:1)`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
