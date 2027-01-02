import { describe, expect, it } from "vitest";

import { brandIssueId } from "../domain/index.ts";
import { createUiStore } from "./ui-store.ts";

const ID_1 = brandIssueId("iss-1");
const ID_2 = brandIssueId("iss-2");
const ID_3 = brandIssueId("iss-3");
const ID_4 = brandIssueId("iss-4");

describe("Ephemeral UI Zustand store", () => {
  it("manages theme, focused issue, toggle/range selection, and overlay flags independently of history", () => {
    const ui = createUiStore({ initialTheme: "dark" });
    expect(ui.getState().theme).toBe("dark");

    ui.getState().toggleTheme();
    expect(ui.getState().theme).toBe("light");
    ui.getState().setTheme("dark");
    expect(ui.getState().theme).toBe("dark");

    ui.getState().setFocusedIssue(ID_2);
    expect(ui.getState().focusedIssueId).toBe(ID_2);

    // Toggle select sets anchor; Shift-range selects contiguous slice in visibleOrder
    ui.getState().toggleIssueSelection(ID_2);
    expect(ui.getState().selectedIssueIds).toEqual([ID_2]);

    ui.getState().selectIssueRange(ID_4, [ID_1, ID_2, ID_3, ID_4]);
    expect(ui.getState().selectedIssueIds).toEqual([ID_2, ID_3, ID_4]);

    // Toggling off removes one ID; clearSelection empties selection
    ui.getState().toggleIssueSelection(ID_3);
    expect(ui.getState().selectedIssueIds).toEqual([ID_2, ID_4]);
    ui.getState().clearSelection();
    expect(ui.getState().selectedIssueIds).toEqual([]);

    ui.getState().setPaletteOpen(true);
    ui.getState().setShortcutHelpOpen(true);
    ui.getState().setCreateIssueOpen(true);
    expect(ui.getState().isPaletteOpen).toBe(true);
    expect(ui.getState().isShortcutHelpOpen).toBe(true);
    expect(ui.getState().isCreateIssueOpen).toBe(true);

    // closeTopOverlay closes one overlay in priority order, then clears selection
    ui.getState().toggleIssueSelection(ID_1);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().isPaletteOpen).toBe(false);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().isCreateIssueOpen).toBe(false);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().isShortcutHelpOpen).toBe(false);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(true);
    expect(ui.getState().selectedIssueIds).toEqual([]);
    expect(ui.getState().closeTopOverlayOrSelection()).toBe(false);

    // selectIssueRange fallback when anchor or target is outside visibleOrder
    ui.getState().setFocusedIssue(null);
    ui.getState().selectIssueRange(ID_4, [ID_1, ID_2]);
    expect(ui.getState().selectedIssueIds).toEqual([ID_4]);
    expect(ui.getState().selectionAnchorId).toBe(ID_4);

    // createUiStore reads initial theme from document.documentElement when initialTheme is omitted
    const prevTheme = document.documentElement.getAttribute("data-theme");
    try {
      document.documentElement.setAttribute("data-theme", "light");
      expect(createUiStore().getState().theme).toBe("light");

      document.documentElement.setAttribute("data-theme", "dark");
      expect(createUiStore().getState().theme).toBe("dark");
    } finally {
      if (prevTheme === null) {
        document.documentElement.removeAttribute("data-theme");
      } else {
        document.documentElement.setAttribute("data-theme", prevTheme);
      }
    }
  });
});
