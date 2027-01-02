import type { Patch } from "immer";

import {
  type DataState,
  type IssueId,
  type LabelId,
  parseIssueId,
  parseLabelId,
} from "../domain/index.ts";

export const HISTORY_LIMIT = 100;
export const COALESCE_WINDOW_MS = 1_000;

export interface HistoryEntry {
  readonly label: string;
  readonly patches: readonly Patch[];
  readonly inversePatches: readonly Patch[];
  readonly issueIds: readonly IssueId[];
  readonly timestamp: number;
  readonly coalesceKey?: string | undefined;
}

export interface HistoryStacks {
  readonly past: readonly HistoryEntry[];
  readonly future: readonly HistoryEntry[];
}

export interface StoreChangeEvent {
  readonly changedIssueIds: readonly IssueId[];
  readonly deletedIssueIds: readonly IssueId[];
  readonly changedLabelIds: readonly LabelId[];
  readonly deletedLabelIds: readonly LabelId[];
  readonly isFullReplace: boolean;
}

export function createEmptyHistory(): HistoryStacks {
  return { past: [], future: [] };
}

export function extractChangeEvent(
  prevData: Readonly<DataState>,
  nextData: Readonly<DataState>,
  patches: readonly Patch[],
  isFullReplace: boolean,
): StoreChangeEvent {
  if (isFullReplace) {
    const changedIssueIds: IssueId[] = [];
    const deletedIssueIds: IssueId[] = [];
    const changedLabelIds: LabelId[] = [];
    const deletedLabelIds: LabelId[] = [];

    for (const rawId of Object.keys(nextData.issues)) {
      const parsed = parseIssueId(rawId);
      if (parsed.ok) {
        changedIssueIds.push(parsed.value);
      }
    }
    for (const rawId of Object.keys(prevData.issues)) {
      if (!Object.hasOwn(nextData.issues, rawId)) {
        const parsed = parseIssueId(rawId);
        if (parsed.ok) {
          deletedIssueIds.push(parsed.value);
        }
      }
    }
    for (const rawId of Object.keys(nextData.labels)) {
      const parsed = parseLabelId(rawId);
      if (parsed.ok) {
        changedLabelIds.push(parsed.value);
      }
    }
    for (const rawId of Object.keys(prevData.labels)) {
      if (!Object.hasOwn(nextData.labels, rawId)) {
        const parsed = parseLabelId(rawId);
        if (parsed.ok) {
          deletedLabelIds.push(parsed.value);
        }
      }
    }

    return {
      changedIssueIds,
      deletedIssueIds,
      changedLabelIds,
      deletedLabelIds,
      isFullReplace: true,
    };
  }

  const touchedIssues = new Set<IssueId>();
  const touchedLabels = new Set<LabelId>();

  for (const patch of patches) {
    const root = patch.path[0];
    const rawId = patch.path[1];
    if (root === "issues" && typeof rawId === "string") {
      const parsed = parseIssueId(rawId);
      if (parsed.ok) {
        touchedIssues.add(parsed.value);
      }
    } else if (root === "labels" && typeof rawId === "string") {
      const parsed = parseLabelId(rawId);
      if (parsed.ok) {
        touchedLabels.add(parsed.value);
      }
    }
  }

  const changedIssueIds: IssueId[] = [];
  const deletedIssueIds: IssueId[] = [];
  for (const id of touchedIssues) {
    if (Object.hasOwn(nextData.issues, id)) {
      changedIssueIds.push(id);
    } else {
      deletedIssueIds.push(id);
    }
  }

  const changedLabelIds: LabelId[] = [];
  const deletedLabelIds: LabelId[] = [];
  for (const id of touchedLabels) {
    if (Object.hasOwn(nextData.labels, id)) {
      changedLabelIds.push(id);
    } else {
      deletedLabelIds.push(id);
    }
  }

  return {
    changedIssueIds,
    deletedIssueIds,
    changedLabelIds,
    deletedLabelIds,
    isFullReplace: false,
  };
}

export function pushHistoryEntry(
  history: HistoryStacks,
  entry: HistoryEntry,
  allowCoalesce: boolean,
): HistoryStacks {
  const last = history.past.at(-1);
  if (
    allowCoalesce &&
    last !== undefined &&
    entry.coalesceKey !== undefined &&
    last.coalesceKey === entry.coalesceKey &&
    entry.timestamp - last.timestamp <= COALESCE_WINDOW_MS
  ) {
    const mergedIds = Array.from(new Set([...last.issueIds, ...entry.issueIds]));
    const mergedEntry: HistoryEntry = {
      label: entry.label,
      patches: [...last.patches, ...entry.patches],
      inversePatches: [...entry.inversePatches, ...last.inversePatches],
      issueIds: mergedIds,
      timestamp: entry.timestamp,
      coalesceKey: entry.coalesceKey,
    };
    return {
      past: [...history.past.slice(0, -1), mergedEntry],
      future: [],
    };
  }

  const appended = [...history.past, entry];
  const capped =
    appended.length > HISTORY_LIMIT
      ? appended.slice(appended.length - HISTORY_LIMIT)
      : appended;

  return {
    past: capped,
    future: [],
  };
}

function patchHasConflictingIssueKey(
  patch: Patch,
  remoteIssueKeys: ReadonlySet<string>,
): boolean {
  if (patch.path.length !== 2 || patch.path[0] !== "issues") {
    return false;
  }
  if (!("value" in patch)) {
    return false;
  }
  const candidate: unknown = patch.value;
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    "key" in candidate &&
    typeof candidate.key === "string" &&
    remoteIssueKeys.has(candidate.key)
  );
}

export function pruneConflictingHistory(
  history: HistoryStacks,
  remoteIssueIds: ReadonlySet<IssueId>,
  remoteIssueKeys?: ReadonlySet<string>,
): HistoryStacks {
  const keysToCheck =
    remoteIssueKeys !== undefined && remoteIssueKeys.size > 0
      ? remoteIssueKeys
      : undefined;
  if (remoteIssueIds.size === 0 && keysToCheck === undefined) {
    return history;
  }

  const hasConflict = (entry: HistoryEntry): boolean => {
    if (entry.issueIds.some((id) => remoteIssueIds.has(id))) {
      return true;
    }
    if (keysToCheck === undefined) {
      return false;
    }
    return (
      entry.patches.some((patch) => patchHasConflictingIssueKey(patch, keysToCheck)) ||
      entry.inversePatches.some((patch) =>
        patchHasConflictingIssueKey(patch, keysToCheck),
      )
    );
  };

  const firstFutureConflictIdx = history.future.findIndex(hasConflict);
  return {
    past: history.past.filter((entry) => !hasConflict(entry)),
    future:
      firstFutureConflictIdx === -1
        ? history.future
        : history.future.slice(0, firstFutureConflictIdx),
  };
}
