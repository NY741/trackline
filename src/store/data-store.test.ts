import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  brandIssueId,
  brandLabelId,
  bulkMoveIssuesCommand,
  createEmptyDataState,
  createIssueCommand,
  createLabelCommand,
  deleteIssueCommand,
  moveIssueCommand,
  parseDataState,
  replaceAllDataCommand,
  updateIssueCommand,
} from "../domain/index.ts";
import { createDataStore, dataStore, useDataStore } from "./data-store.ts";
import { COALESCE_WINDOW_MS, type StoreChangeEvent } from "./history.ts";

const ISS_1 = brandIssueId("iss-1");
const ISS_2 = brandIssueId("iss-2");
const ISS_3 = brandIssueId("iss-3");
const LBL_BUG = brandLabelId("lbl-bug");
const LBL_UX = brandLabelId("lbl-ux");

describe("Zustand + Immer patch dataStore", () => {
  it("dispatches commands, emits change events, undoes and redoes mutations, and ignores no-ops", () => {
    let now = 1_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });
    const events: StoreChangeEvent[] = [];
    const unsubscribe = store.getState().subscribeToChanges((ev) => {
      events.push(ev);
    });

    expect(
      store.getState().dispatch(createLabelCommand, {
        id: LBL_BUG,
        name: "Bug",
        color: "red",
      }),
    ).toBe(true);

    expect(
      store.getState().dispatch(createIssueCommand, {
        id: ISS_1,
        title: "Implement undo/redo",
        labelIds: [LBL_BUG],
        now,
      }),
    ).toBe(true);

    now = 1_500;
    expect(
      store.getState().dispatch(moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a0",
        now,
      }),
    ).toBe(true);
    expect(store.getState().lastMutation?.label).toBe("Move TRK-1 to Done");

    // No-op move emits nothing and pushes nothing
    const pastBeforeNoop = store.getState().history.past.length;
    const eventsBeforeNoop = events.length;
    expect(
      store.getState().dispatch(moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a0",
        now: 2_000,
      }),
    ).toBe(false);
    expect(store.getState().history.past).toHaveLength(pastBeforeNoop);
    expect(events).toHaveLength(eventsBeforeNoop);

    // Undo move -> backlog
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]?.status).toBe("backlog");
    expect(store.getState().history.future).toHaveLength(1);

    // Undo create -> deletedIssueIds emitted
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]).toBeUndefined();
    expect(events.at(-1)?.deletedIssueIds).toEqual([ISS_1]);

    // Redo create & redo move
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]?.status).toBe("done");
    expect(store.getState().redo()).toBe(false);

    unsubscribe();
    expect(parseDataState(store.getState().data).ok).toBe(true);
  });

  it("coalesces rapid text updates within 1000 ms, unwinds cleanly on single undo, and ends coalescing on blur (endCoalesce)", () => {
    let now = 5_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });

    store.getState().dispatch(createIssueCommand, {
      id: ISS_1,
      title: "A",
      now,
    });

    // 3 keystrokes within 1000 ms merge into 1 history entry
    now = 5_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "AB" },
      now,
    });
    now = 5_600;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABC" },
      now,
    });
    now = 6_100;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABCD" },
      now,
    });

    expect(store.getState().history.past).toHaveLength(2); // create + 1 coalesced edit

    // Single undo restores exact pre-burst title ("A") and updatedAt (5000)
    store.getState().undo();
    expect(store.getState().data.issues[ISS_1]?.title).toBe("A");
    expect(store.getState().data.issues[ISS_1]?.updatedAt).toBe(5_000);

    // Single redo restores final post-burst title ("ABCD") and updatedAt (6100)
    store.getState().redo();
    expect(store.getState().data.issues[ISS_1]?.title).toBe("ABCD");
    expect(store.getState().data.issues[ISS_1]?.updatedAt).toBe(6_100);

    // Blur (endCoalesce) forces next keystroke even 100 ms later onto a separate entry
    now = 6_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABCDE" },
      now,
    });
    store.getState().endCoalesce();
    now = 6_300;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABCDEF" },
      now,
    });

    store.getState().undo();
    expect(store.getState().data.issues[ISS_1]?.title).toBe("ABCDE");
  });

  it("clears history on data/replaceAll, validates hydrate, and applies remote tab changes silently while pruning conflicting history", () => {
    let now = 1_000;
    const store = createDataStore({ clock: () => now });
    expect(store.getState().status).toBe("loading");

    const seed = createEmptyDataState();
    createIssueCommand.run(seed, { id: ISS_1, title: "First", now: 100 });
    createIssueCommand.run(seed, { id: ISS_2, title: "Second", now: 200 });

    const events: StoreChangeEvent[] = [];
    store.getState().subscribeToChanges((ev) => {
      events.push(ev);
    });

    expect(store.getState().hydrate(seed, "ready")).toEqual({
      ok: true,
      value: undefined,
    });
    expect(store.getState().status).toBe("ready");
    expect(events).toHaveLength(0);

    // Local edits to ISS_1 and ISS_2
    now = 1_100;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { priority: "high" },
      now,
    });
    now = 1_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_2,
      patch: { priority: "low" },
      now,
    });
    expect(store.getState().history.past).toHaveLength(2);

    // Sibling tab modifies ISS_1 and creates ISS_3 while deleting nothing
    const eventsBeforeRemote = events.length;
    const remoteIss1 = store.getState().data.issues[ISS_1];
    if (!remoteIss1) throw new Error("Missing ISS_1");
    store.getState().applyRemoteChanges({
      upsertedIssues: [
        { ...remoteIss1, title: "Edited in Tab B", updatedAt: 2_000 },
        {
          id: ISS_3,
          key: "TRK-3",
          title: "Created in Tab B",
          description: "",
          status: "todo",
          priority: "medium",
          labelIds: [],
          assigneeId: null,
          sprintId: null,
          order: "a0",
          createdAt: 2_100,
          updatedAt: 2_100,
        },
      ],
      deletedIssueIds: [],
      nextIssueNumber: 4,
    });

    // Zero local change events emitted (prevents BroadcastChannel ping-pong)
    expect(events).toHaveLength(eventsBeforeRemote);
    expect(store.getState().data.issues[ISS_1]?.title).toBe("Edited in Tab B");
    expect(store.getState().data.issues[ISS_3]?.key).toBe("TRK-3");
    expect(store.getState().data.nextIssueNumber).toBe(4);

    // ISS_1 undo entry was pruned; ISS_2 undo entry remains intact!
    expect(store.getState().history.past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().data.issues[ISS_2]?.priority).toBe("none");
    expect(store.getState().data.issues[ISS_1]?.title).toBe("Edited in Tab B");

    // Remote deletion removes ISS_3 cleanly
    store.getState().applyRemoteChanges({
      upsertedIssues: [],
      deletedIssueIds: [ISS_3],
    });
    expect(store.getState().data.issues[ISS_3]).toBeUndefined();

    // replaceAll clears history and emits isFullReplace: true
    const replacement = createEmptyDataState();
    createIssueCommand.run(replacement, {
      id: ISS_2,
      title: "Replacement",
      now: 3_000,
    });
    store.getState().dispatch(replaceAllDataCommand, {
      data: replacement,
      reason: "Import JSON",
    });
    expect(store.getState().history).toEqual({ past: [], future: [] });
    expect(events.at(-1)).toEqual({
      changedIssueIds: [ISS_2],
      deletedIssueIds: [ISS_1],
      changedLabelIds: [],
      deletedLabelIds: [],
      isFullReplace: true,
    });
  });

  it("executes batch mutations and patch undo/redo on a 10,000-issue dataset with compact O(diff) patches", () => {
    const bulkData = createEmptyDataState();
    for (let i = 1; i <= 10_000; i += 1) {
      const id = brandIssueId(`iss-${String(i)}`);
      bulkData.issues[id] = {
        id,
        key: `TRK-${String(i)}`,
        title: `Issue ${String(i)}`,
        description: "",
        status: "backlog",
        priority: "none",
        labelIds: [],
        assigneeId: null,
        sprintId: null,
        order: "a0",
        createdAt: 1_000,
        updatedAt: 1_000,
      };
    }
    bulkData.nextIssueNumber = 10_001;

    const store = createDataStore({
      initialData: bulkData,
      initialStatus: "ready",
      clock: () => 2_000,
    });

    const movedIds = Array.from({ length: 12 }, (_, idx) =>
      brandIssueId(`iss-${String(idx + 1)}`),
    );
    store.getState().dispatch(bulkMoveIssuesCommand, {
      ids: movedIds,
      status: "done",
      afterOrder: null,
      beforeOrder: null,
      now: 2_000,
    });

    expect(store.getState().history.past).toHaveLength(1);
    const entry = store.getState().history.past[0];
    expect(entry?.issueIds).toHaveLength(12);
    // Compact diff: <= 36 scalar patches for 12 issues despite 10,000 issues in memory
    expect(entry?.patches.length).toBeLessThanOrEqual(36);

    store.getState().undo();
    expect(store.getState().data.issues[brandIssueId("iss-1")]?.status).toBe("backlog");
    store.getState().redo();
    expect(store.getState().data.issues[brandIssueId("iss-12")]?.status).toBe("done");

    // Deleting an issue and undoing restores it seamlessly
    store.getState().dispatch(deleteIssueCommand, {
      id: brandIssueId("iss-5"),
    });
    expect(store.getState().data.issues[brandIssueId("iss-5")]).toBeUndefined();
    store.getState().undo();
    expect(store.getState().data.issues[brandIssueId("iss-5")]?.key).toBe("TRK-5");
  });

  it("handles default clock, empty undo, label undo/replace, invalid hydrate, status updates, no-op remote changes, and useDataStore hook", () => {
    const store = createDataStore();
    expect(store.getState().undo()).toBe(false);

    const events: StoreChangeEvent[] = [];
    store.getState().subscribeToChanges((ev) => {
      events.push(ev);
    });

    // Default Date.now() clock works when clock option is omitted
    expect(
      store.getState().dispatch(createLabelCommand, {
        id: LBL_BUG,
        name: "Bug",
        color: "red",
      }),
    ).toBe(true);
    expect(store.getState().lastMutation?.timestamp).toBeGreaterThan(0);

    // Undo label creation emits deletedLabelIds
    expect(store.getState().undo()).toBe(true);
    expect(events.at(-1)?.deletedLabelIds).toEqual([LBL_BUG]);

    // replaceAll with added and removed labels populates changedLabelIds and deletedLabelIds
    store.getState().dispatch(createLabelCommand, {
      id: LBL_BUG,
      name: "Bug",
      color: "red",
    });
    const replacementWithNewLabel = createEmptyDataState();
    createLabelCommand.run(replacementWithNewLabel, {
      id: LBL_UX,
      name: "UX",
      color: "blue",
    });
    store.getState().dispatch(replaceAllDataCommand, {
      data: replacementWithNewLabel,
      reason: "Replace labels",
    });
    expect(events.at(-1)).toEqual({
      changedIssueIds: [],
      deletedIssueIds: [],
      changedLabelIds: [LBL_UX],
      deletedLabelIds: [LBL_BUG],
      isFullReplace: true,
    });

    // Empty remote changes payload is a silent no-op
    const dataBeforeEmptyRemote = store.getState().data;
    const eventsBeforeEmptyRemote = events.length;
    store.getState().applyRemoteChanges({
      upsertedIssues: [],
      deletedIssueIds: [],
    });
    expect(store.getState().data).toBe(dataBeforeEmptyRemote);
    expect(events).toHaveLength(eventsBeforeEmptyRemote);

    // setStatus transitions store status
    store.getState().setStatus("memory-only");
    expect(store.getState().status).toBe("memory-only");

    // Corrupted DataState fails hydrate validation and sets status to "error"
    const invalidData = {
      ...createEmptyDataState(),
      nextIssueNumber: 0,
    };
    const hydrateResult = store.getState().hydrate(invalidData);
    expect(hydrateResult.ok).toBe(false);
    expect(store.getState().status).toBe("error");

    // useDataStore subscribes to the singleton dataStore via React renderHook
    const { result } = renderHook(() => useDataStore((state) => state.status));
    expect(result.current).toBe(dataStore.getState().status);
  });

  it("splits coalescing after COALESCE_WINDOW_MS without endCoalesce and clears non-empty future on new dispatch", () => {
    let now = 5_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });

    store.getState().dispatch(createIssueCommand, {
      id: ISS_1,
      title: "A",
      now,
    });

    now = 5_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "AB" },
      now,
    });

    // Advance past COALESCE_WINDOW_MS without calling endCoalesce()
    now = 5_200 + COALESCE_WINDOW_MS + 1;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABC" },
      now,
    });

    expect(store.getState().history.past).toHaveLength(3);
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]?.title).toBe("AB");
    expect(store.getState().history.future).toHaveLength(1);

    // Dispatching a new command clears the non-empty future stack
    now += 100;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { title: "ABD" },
      now,
    });
    expect(store.getState().history.future).toHaveLength(0);
  });

  it("prunes conflicting entries from history.future and ignores stale remote nextIssueNumber", () => {
    let now = 1_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });

    store.getState().dispatch(createIssueCommand, {
      id: ISS_1,
      title: "First",
      now,
    });
    now = 1_100;
    store.getState().dispatch(createIssueCommand, {
      id: ISS_2,
      title: "Second",
      now,
    });
    now = 1_200;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_2,
      patch: { priority: "low" },
      now,
    });
    now = 1_300;
    store.getState().dispatch(updateIssueCommand, {
      id: ISS_1,
      patch: { priority: "high" },
      now,
    });

    // Move both updates to history.future
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().history.future).toHaveLength(2);
    expect(store.getState().data.nextIssueNumber).toBe(3);

    const remoteIss1 = store.getState().data.issues[ISS_1];
    if (!remoteIss1) throw new Error("Missing ISS_1");
    store.getState().applyRemoteChanges({
      upsertedIssues: [
        { ...remoteIss1, title: "Remote Tab B update", updatedAt: 2_000 },
      ],
      deletedIssueIds: [],
      nextIssueNumber: 2, // stale compared to local 3
    });

    expect(store.getState().data.nextIssueNumber).toBe(3);
    expect(store.getState().history.future).toHaveLength(1);
    expect(store.getState().history.future[0]?.issueIds).toEqual([ISS_2]);
  });

  it("preserves monotonic nextIssueNumber across undo and redo after remote createIssue", () => {
    const now = 1_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });

    // Tab A creates TRK-1 (nextIssueNumber: 1 -> 2)
    store.getState().dispatch(createIssueCommand, {
      id: ISS_1,
      title: "Tab A issue",
      now,
    });
    expect(store.getState().data.nextIssueNumber).toBe(2);
    expect(parseDataState(store.getState().data).ok).toBe(true);

    // Tab B creates TRK-2 and syncs nextIssueNumber: 3
    store.getState().applyRemoteChanges({
      upsertedIssues: [
        {
          id: ISS_2,
          key: "TRK-2",
          title: "Tab B issue",
          description: "",
          status: "backlog",
          priority: "none",
          labelIds: [],
          assigneeId: null,
          sprintId: null,
          order: "a0",
          createdAt: 1_100,
          updatedAt: 1_100,
        },
      ],
      deletedIssueIds: [],
      nextIssueNumber: 3,
    });
    expect(store.getState().data.nextIssueNumber).toBe(3);
    expect(parseDataState(store.getState().data).ok).toBe(true);

    // Tab A undoes TRK-1 creation -> TRK-2 still exists, so nextIssueNumber must stay >= 3
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]).toBeUndefined();
    expect(store.getState().data.nextIssueNumber).toBeGreaterThanOrEqual(3);
    expect(parseDataState(store.getState().data).ok).toBe(true);

    // Tab A redoes TRK-1 creation -> TRK-2 still exists, so nextIssueNumber must stay >= 3
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]?.key).toBe("TRK-1");
    expect(store.getState().data.nextIssueNumber).toBeGreaterThanOrEqual(3);
    expect(parseDataState(store.getState().data).ok).toBe(true);
  });

  it("prunes undone issue/create from future and advances nextIssueNumber when remote upserts an issue reusing that key", () => {
    const now = 1_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });

    // Tab A creates ISS_1 (TRK-1) and immediately undoes it
    expect(
      store.getState().dispatch(createIssueCommand, {
        id: ISS_1,
        title: "Tab A undone issue",
        now,
      }),
    ).toBe(true);
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().data.issues[ISS_1]).toBeUndefined();
    expect(store.getState().data.nextIssueNumber).toBe(1);
    expect(store.getState().history.future).toHaveLength(1);

    // Tab B creates ISS_2 reusing TRK-1 and syncs without explicit nextIssueNumber
    store.getState().applyRemoteChanges({
      upsertedIssues: [
        {
          id: ISS_2,
          key: "TRK-1",
          title: "Tab B issue reusing TRK-1",
          description: "",
          status: "backlog",
          priority: "none",
          labelIds: [],
          assigneeId: null,
          sprintId: null,
          order: "a0",
          createdAt: 1_100,
          updatedAt: 1_100,
        },
      ],
      deletedIssueIds: [],
    });

    expect(store.getState().data.nextIssueNumber).toBe(2);
    expect(store.getState().history.future).toHaveLength(0);
    expect(store.getState().redo()).toBe(false);
    expect(parseDataState(store.getState().data).ok).toBe(true);
  });

  it("clears history.future and aborts redo() if applying the redo patch would create duplicate issue keys", () => {
    const now = 1_000;
    const store = createDataStore({
      initialStatus: "ready",
      clock: () => now,
    });

    store.getState().dispatch(createIssueCommand, {
      id: ISS_1,
      title: "Existing TRK-1",
      now,
    });

    // Inject a stale redo entry that inserts ISS_2 with duplicate key TRK-1
    store.setState((prev) => ({
      history: {
        past: prev.history.past,
        future: [
          {
            label: "Create TRK-1",
            patches: [
              {
                op: "add",
                path: ["issues", ISS_2],
                value: {
                  id: ISS_2,
                  key: "TRK-1",
                  title: "Duplicate key issue",
                  description: "",
                  status: "backlog",
                  priority: "none",
                  labelIds: [],
                  assigneeId: null,
                  sprintId: null,
                  order: "a1",
                  createdAt: 1_100,
                  updatedAt: 1_100,
                },
              },
            ],
            inversePatches: [{ op: "remove", path: ["issues", ISS_2] }],
            issueIds: [ISS_2],
            timestamp: 1_100,
          },
        ],
      },
    }));

    expect(store.getState().redo()).toBe(false);
    expect(store.getState().history.future).toHaveLength(0);
    expect(store.getState().data.issues[ISS_2]).toBeUndefined();
    expect(parseDataState(store.getState().data).ok).toBe(true);
  });
});
