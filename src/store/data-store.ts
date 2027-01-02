import { applyPatches, enablePatches, produce, produceWithPatches } from "immer";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import {
  type Command,
  createEmptyDataState,
  type DataState,
  err,
  type Issue,
  type IssueId,
  ok,
  parseDataState,
  parseIssueKeyNumber,
  type Result,
} from "../domain/index.ts";
import {
  createEmptyHistory,
  extractChangeEvent,
  type HistoryEntry,
  type HistoryStacks,
  pruneConflictingHistory,
  pushHistoryEntry,
  type StoreChangeEvent,
} from "./history.ts";

export type StoreStatus = "loading" | "ready" | "memory-only" | "error";

export interface LastMutationSummary {
  readonly label: string;
  readonly canUndo: boolean;
  readonly timestamp: number;
}

export interface RemoteChangesPayload {
  readonly upsertedIssues: readonly Issue[];
  readonly deletedIssueIds: readonly IssueId[];
  readonly nextIssueNumber?: number | undefined;
}

export type StoreChangeListener = (event: StoreChangeEvent) => void;

export interface StoreState {
  readonly data: DataState;
  readonly status: StoreStatus;
  readonly history: HistoryStacks;
  readonly lastMutation: LastMutationSummary | null;
  readonly dispatch: <P>(cmd: Command<P>, payload: P) => boolean;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly endCoalesce: () => void;
  readonly hydrate: (
    data: DataState,
    status?: Exclude<StoreStatus, "loading">,
  ) => Result<void>;
  readonly setStatus: (status: StoreStatus) => void;
  readonly applyRemoteChanges: (payload: RemoteChangesPayload) => void;
  readonly subscribeToChanges: (listener: StoreChangeListener) => () => void;
}

export interface CreateDataStoreOptions {
  readonly initialData?: DataState | undefined;
  readonly initialStatus?: StoreStatus | undefined;
  readonly clock?: (() => number) | undefined;
}

export type DataStoreApi = StoreApi<StoreState>;

function ensureMonotonicNextIssueNumber(data: DataState): DataState {
  let maxKeyNum = 0;
  for (const issue of Object.values(data.issues)) {
    const parsed = parseIssueKeyNumber(issue.key);
    if (parsed.ok && parsed.value > maxKeyNum) {
      maxKeyNum = parsed.value;
    }
  }
  if (data.nextIssueNumber <= maxKeyNum) {
    return produce<DataState, DataState>(data, (draft) => {
      draft.nextIssueNumber = maxKeyNum + 1;
    });
  }
  return data;
}

export function createDataStore(options?: CreateDataStoreOptions): DataStoreApi {
  enablePatches();
  const clock = options?.clock ?? (() => Date.now());
  const listeners = new Set<StoreChangeListener>();
  let coalesceWindowOpen = false;

  function emitChange(event: StoreChangeEvent): void {
    if (
      !event.isFullReplace &&
      event.changedIssueIds.length === 0 &&
      event.deletedIssueIds.length === 0 &&
      event.changedLabelIds.length === 0 &&
      event.deletedLabelIds.length === 0
    ) {
      return;
    }
    for (const listener of listeners) {
      listener(event);
    }
  }

  return createStore<StoreState>((set, get) => ({
    data: options?.initialData ?? createEmptyDataState(),
    status: options?.initialStatus ?? "loading",
    history: createEmptyHistory(),
    lastMutation: null,

    dispatch: <P>(cmd: Command<P>, payload: P): boolean => {
      const current = get();
      const label = cmd.label(payload, current.data);
      const [nextData, patches, inversePatches] = produceWithPatches<
        DataState,
        DataState
      >(current.data, (draft) => {
        cmd.run(draft, payload);
      });

      if (patches.length === 0) {
        return false;
      }

      const timestamp = clock();
      const isFullReplace = cmd.resetsHistory === true;
      const changeEvent = extractChangeEvent(
        current.data,
        nextData,
        patches,
        isFullReplace,
      );

      if (isFullReplace) {
        coalesceWindowOpen = false;
        set({
          data: nextData,
          history: createEmptyHistory(),
          lastMutation: {
            label,
            canUndo: false,
            timestamp,
          },
        });
        emitChange(changeEvent);
        return true;
      }

      const coalesceKey = cmd.coalesceKey?.(payload);
      const entryIssueIds = [
        ...changeEvent.changedIssueIds,
        ...changeEvent.deletedIssueIds,
      ];
      const entry: HistoryEntry = {
        label,
        patches,
        inversePatches,
        issueIds: entryIssueIds,
        timestamp,
        coalesceKey,
      };

      const nextHistory = pushHistoryEntry(current.history, entry, coalesceWindowOpen);
      coalesceWindowOpen = coalesceKey !== undefined;

      set({
        data: nextData,
        history: nextHistory,
        lastMutation: {
          label,
          canUndo: true,
          timestamp,
        },
      });
      emitChange(changeEvent);
      return true;
    },

    undo: (): boolean => {
      const current = get();
      const entry = current.history.past.at(-1);
      if (entry === undefined) {
        return false;
      }

      coalesceWindowOpen = false;
      const patchedData = applyPatches(current.data, [...entry.inversePatches]);
      const nextData = ensureMonotonicNextIssueNumber(patchedData);
      const changeEvent = extractChangeEvent(
        current.data,
        nextData,
        entry.inversePatches,
        false,
      );

      set({
        data: nextData,
        history: {
          past: current.history.past.slice(0, -1),
          future: [entry, ...current.history.future],
        },
      });
      emitChange(changeEvent);
      return true;
    },

    redo: (): boolean => {
      const current = get();
      const entry = current.history.future[0];
      if (entry === undefined) {
        return false;
      }

      coalesceWindowOpen = false;
      const patchedData = applyPatches(current.data, [...entry.patches]);
      const seenKeys = new Set<string>();
      for (const issue of Object.values(patchedData.issues)) {
        if (seenKeys.has(issue.key)) {
          set({
            history: {
              past: current.history.past,
              future: [],
            },
          });
          return false;
        }
        seenKeys.add(issue.key);
      }

      const nextData = ensureMonotonicNextIssueNumber(patchedData);
      const changeEvent = extractChangeEvent(
        current.data,
        nextData,
        entry.patches,
        false,
      );

      set({
        data: nextData,
        history: {
          past: [...current.history.past, entry],
          future: current.history.future.slice(1),
        },
      });
      emitChange(changeEvent);
      return true;
    },

    endCoalesce: (): void => {
      coalesceWindowOpen = false;
    },

    hydrate: (
      data: DataState,
      status: Exclude<StoreStatus, "loading"> = "ready",
    ): Result<void> => {
      const validated = parseDataState(data);
      if (!validated.ok) {
        set({ status: "error" });
        return err(validated.error);
      }
      coalesceWindowOpen = false;
      set({
        data: structuredClone(validated.value),
        status,
        history: createEmptyHistory(),
        lastMutation: null,
      });
      return ok(undefined);
    },

    setStatus: (status: StoreStatus): void => {
      set({ status });
    },

    applyRemoteChanges: (payload: RemoteChangesPayload): void => {
      const current = get();
      const touchedIds = new Set<IssueId>(payload.deletedIssueIds);
      for (const issue of payload.upsertedIssues) {
        touchedIds.add(issue.id);
      }
      if (touchedIds.size === 0 && payload.nextIssueNumber === undefined) {
        return;
      }

      const remoteIssueKeys = new Set<string>(
        payload.upsertedIssues.map((iss) => iss.key),
      );

      const nextData = produce<DataState, DataState>(current.data, (draft) => {
        for (const deletedId of payload.deletedIssueIds) {
          if (Object.hasOwn(draft.issues, deletedId)) {
            Reflect.deleteProperty(draft.issues, deletedId);
          }
        }
        for (const issue of payload.upsertedIssues) {
          draft.issues[issue.id] = structuredClone(issue);
          const parsedKey = parseIssueKeyNumber(issue.key);
          if (parsedKey.ok && parsedKey.value + 1 > draft.nextIssueNumber) {
            draft.nextIssueNumber = parsedKey.value + 1;
          }
        }
        if (
          payload.nextIssueNumber !== undefined &&
          payload.nextIssueNumber > draft.nextIssueNumber
        ) {
          draft.nextIssueNumber = payload.nextIssueNumber;
        }
      });

      coalesceWindowOpen = false;
      set({
        data: nextData,
        history: pruneConflictingHistory(current.history, touchedIds, remoteIssueKeys),
      });
    },

    subscribeToChanges: (listener: StoreChangeListener): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  }));
}

export const dataStore = /* @__PURE__ */ createDataStore();

export function useDataStore<T>(selector: (state: StoreState) => T): T {
  return useStore(dataStore, selector);
}
