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

    const darkResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(darkResults.passes.length).toBeGreaterThan(0);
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

    const lightResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(lightResults.passes.length).toBeGreaterThan(0);
    expect(lightResults.violations).toEqual([]);
  });

  test("honors prefers-reduced-motion media preference", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    const duration = await page
      .getByRole("button", { name: /switch to light theme/i })
      .evaluate((el) => window.getComputedStyle(el).transitionDuration);
    expect(Number.parseFloat(duration)).toBeLessThanOrEqual(0.001);
  });
});
