import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import type { IssueId } from "../domain/index.ts";

export type Theme = "dark" | "light";

export interface UiStoreState {
  readonly theme: Theme;
  readonly focusedIssueId: IssueId | null;
  readonly selectedIssueIds: readonly IssueId[];
  readonly selectionAnchorId: IssueId | null;
  readonly isPaletteOpen: boolean;
  readonly isShortcutHelpOpen: boolean;
  readonly isCreateIssueOpen: boolean;
  readonly setTheme: (theme: Theme) => void;
  readonly toggleTheme: () => Theme;
  readonly syncThemeFromDom: () => void;
  readonly setFocusedIssue: (id: IssueId | null) => void;
  readonly toggleIssueSelection: (id: IssueId) => void;
  readonly selectIssueRange: (
    targetId: IssueId,
    visibleOrder: readonly IssueId[],
  ) => void;
  readonly clearSelection: () => void;
  readonly setPaletteOpen: (open: boolean) => void;
  readonly setShortcutHelpOpen: (open: boolean) => void;
  readonly setCreateIssueOpen: (open: boolean) => void;
  readonly closeTopOverlayOrSelection: () => boolean;
}

export interface CreateUiStoreOptions {
  readonly initialTheme?: Theme | undefined;
}

export type UiStoreApi = StoreApi<UiStoreState>;

function readDomTheme(): Theme {
  if (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-theme") === "light"
  ) {
    return "light";
  }
  return "dark";
}

function writeDomTheme(theme: Theme): void {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
  }
}

export function createUiStore(options?: CreateUiStoreOptions): UiStoreApi {
  const initialTheme = options?.initialTheme ?? readDomTheme();

  return createStore<UiStoreState>((set, get) => ({
    theme: initialTheme,
    focusedIssueId: null,
    selectedIssueIds: [],
    selectionAnchorId: null,
    isPaletteOpen: false,
    isShortcutHelpOpen: false,
    isCreateIssueOpen: false,

    setTheme: (theme: Theme): void => {
      writeDomTheme(theme);
      set({ theme });
    },

    toggleTheme: (): Theme => {
      const nextTheme: Theme = get().theme === "dark" ? "light" : "dark";
      writeDomTheme(nextTheme);
      set({ theme: nextTheme });
      return nextTheme;
    },

    syncThemeFromDom: (): void => {
      const domTheme = readDomTheme();
      if (get().theme !== domTheme) {
        set({ theme: domTheme });
      }
    },

    setFocusedIssue: (id: IssueId | null): void => {
      set({ focusedIssueId: id });
    },

    toggleIssueSelection: (id: IssueId): void => {
      const current = get().selectedIssueIds;
      const exists = current.includes(id);
      const next = exists ? current.filter((item) => item !== id) : [...current, id];
      set({
        selectedIssueIds: next,
        selectionAnchorId: id,
      });
    },

    selectIssueRange: (targetId: IssueId, visibleOrder: readonly IssueId[]): void => {
      const anchor = get().selectionAnchorId ?? get().focusedIssueId ?? targetId;
      const anchorIndex = visibleOrder.indexOf(anchor);
      const targetIndex = visibleOrder.indexOf(targetId);

      if (anchorIndex === -1 || targetIndex === -1) {
        set({
          selectedIssueIds: [targetId],
          selectionAnchorId: targetId,
        });
        return;
      }

      const start = Math.min(anchorIndex, targetIndex);
      const end = Math.max(anchorIndex, targetIndex);
      const rangeIds = visibleOrder.slice(start, end + 1);
      const merged = Array.from(new Set([...get().selectedIssueIds, ...rangeIds]));
      set({ selectedIssueIds: merged });
    },

    clearSelection: (): void => {
      set({ selectedIssueIds: [], selectionAnchorId: null });
    },

    setPaletteOpen: (open: boolean): void => {
      set({ isPaletteOpen: open });
    },

    setShortcutHelpOpen: (open: boolean): void => {
      set({ isShortcutHelpOpen: open });
    },

    setCreateIssueOpen: (open: boolean): void => {
      set({ isCreateIssueOpen: open });
    },

    closeTopOverlayOrSelection: (): boolean => {
      const state = get();
      if (state.isPaletteOpen) {
        set({ isPaletteOpen: false });
        return true;
      }
      if (state.isCreateIssueOpen) {
        set({ isCreateIssueOpen: false });
        return true;
      }
      if (state.isShortcutHelpOpen) {
        set({ isShortcutHelpOpen: false });
        return true;
      }
      if (state.selectedIssueIds.length > 0) {
        set({ selectedIssueIds: [], selectionAnchorId: null });
        return true;
      }
      return false;
    },
  }));
}

export const uiStore = /* @__PURE__ */ createUiStore();

export function useUiStore<T>(selector: (state: UiStoreState) => T): T {
  return useStore(uiStore, selector);
}
