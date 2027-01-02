import { enablePatches, produceWithPatches } from "immer";
import { beforeAll, describe, expect, it } from "vitest";

import {
  brandIssueId,
  brandLabelId,
  createEmptyDataState,
  createIssueCommand,
  createLabelCommand,
  type DataState,
  deleteIssueCommand,
  updateIssueCommand,
} from "../domain/index.ts";
import {
  COALESCE_WINDOW_MS,
  createEmptyHistory,
  extractChangeEvent,
  HISTORY_LIMIT,
  type HistoryEntry,
  pruneConflictingHistory,
  pushHistoryEntry,
} from "./history.ts";

beforeAll(() => {
  enablePatches();
});

const ISS_1 = brandIssueId("iss-1");
const ISS_2 = brandIssueId("iss-2");
const LBL_1 = brandLabelId("lbl-1");
const LBL_2 = brandLabelId("lbl-2");

describe("Patch history & change extraction", () => {
  it("classifies nested array removals (removing one label from issue.labelIds) as changedIssueIds, never deletedIssueIds", () => {
    const state = createEmptyDataState();
    createLabelCommand.run(state, { id: LBL_1, name: "Bug", color: "red" });
    createLabelCommand.run(state, { id: LBL_2, name: "UX", color: "blue" });
    createIssueCommand.run(state, {
      id: ISS_1,
      title: "Test label removal",
      labelIds: [LBL_1, LBL_2],
      now: 100,
    });

    const [afterLabelRemoved, removeLabelPatches] = produceWithPatches<
      DataState,
      DataState
    >(state, (draft) => {
      updateIssueCommand.run(draft, {
        id: ISS_1,
        patch: { labelIds: [LBL_1] },
        now: 200,
      });
    });

    const labelRemovalEvent = extractChangeEvent(
      state,
      afterLabelRemoved,
      removeLabelPatches,
      false,
    );
    expect(labelRemovalEvent).toEqual({
      changedIssueIds: [ISS_1],
      deletedIssueIds: [],
      changedLabelIds: [],
      deletedLabelIds: [],
      isFullReplace: false,
    });

    const [afterIssueDeleted, deletePatches] = produceWithPatches<DataState, DataState>(
      afterLabelRemoved,
      (draft) => {
        deleteIssueCommand.run(draft, { id: ISS_1 });
      },
    );
    const deleteEvent = extractChangeEvent(
      afterLabelRemoved,
      afterIssueDeleted,
      deletePatches,
      false,
    );
    expect(deleteEvent.changedIssueIds).toEqual([]);
    expect(deleteEvent.deletedIssueIds).toEqual([ISS_1]);
  });

  it("enforces the 100-entry cap, merges coalesced entries in reverse inversePatch order, and prunes remote conflicts", () => {
    let history = createEmptyHistory();

    for (let i = 0; i < HISTORY_LIMIT + 15; i += 1) {
      const entry: HistoryEntry = {
        label: `Edit ${String(i)}`,
        patches: [{ op: "replace", path: ["nextIssueNumber"], value: i + 2 }],
        inversePatches: [{ op: "replace", path: ["nextIssueNumber"], value: i + 1 }],
        issueIds: i % 2 === 0 ? [ISS_1] : [ISS_2],
        timestamp: i * 2_000,
      };
      history = pushHistoryEntry(history, entry, false);
    }

    expect(history.past).toHaveLength(HISTORY_LIMIT);
    expect(history.past[0]?.label).toBe("Edit 15");

    // Coalescing reverses inversePatches order
    let coalesced = createEmptyHistory();
    coalesced = pushHistoryEntry(
      coalesced,
      {
        label: "Update TRK-1",
        patches: [{ op: "replace", path: ["issues", ISS_1, "title"], value: "AB" }],
        inversePatches: [
          { op: "replace", path: ["issues", ISS_1, "title"], value: "A" },
        ],
        issueIds: [ISS_1],
        timestamp: 1_000,
        coalesceKey: `${ISS_1}:title`,
      },
      true,
    );
    coalesced = pushHistoryEntry(
      coalesced,
      {
        label: "Update TRK-1",
        patches: [{ op: "replace", path: ["issues", ISS_1, "title"], value: "ABC" }],
        inversePatches: [
          { op: "replace", path: ["issues", ISS_1, "title"], value: "AB" },
        ],
        issueIds: [ISS_1],
        timestamp: 1_000 + COALESCE_WINDOW_MS,
        coalesceKey: `${ISS_1}:title`,
      },
      true,
    );
    expect(coalesced.past).toHaveLength(1);
    expect(coalesced.past[0]?.patches).toHaveLength(2);
    expect(coalesced.past[0]?.inversePatches[0]?.value).toBe("AB");
    expect(coalesced.past[0]?.inversePatches[1]?.value).toBe("A");

    // Remote conflict pruning drops ISS_1 entries from both past and future while keeping ISS_2
    const withFuture = {
      past: [
        {
          label: "Keep ISS_2",
          patches: [],
          inversePatches: [],
          issueIds: [ISS_2],
          timestamp: 10,
        },
        {
          label: "Drop batch touching ISS_1",
          patches: [],
          inversePatches: [],
          issueIds: [ISS_2, ISS_1],
          timestamp: 20,
        },
      ],
      future: [
        {
          label: "Drop future ISS_1",
          patches: [],
          inversePatches: [],
          issueIds: [ISS_1],
          timestamp: 30,
        },
      ],
    };

    const pruned = pruneConflictingHistory(withFuture, new Set([ISS_1]));
    expect(pruned.past.map((e) => e.label)).toEqual(["Keep ISS_2"]);
    expect(pruned.future).toHaveLength(0);

    // Empty remoteIssueIds set returns the original history reference unchanged
    expect(pruneConflictingHistory(withFuture, new Set())).toBe(withFuture);
  });

  it("extracts changedLabelIds and deletedLabelIds on full replace and incremental label mutations", () => {
    const prev = createEmptyDataState();
    createLabelCommand.run(prev, { id: LBL_1, name: "Bug", color: "red" });

    const next = createEmptyDataState();
    createLabelCommand.run(next, { id: LBL_2, name: "UX", color: "blue" });

    const fullReplaceEvent = extractChangeEvent(prev, next, [], true);
    expect(fullReplaceEvent).toEqual({
      changedIssueIds: [],
      deletedIssueIds: [],
      changedLabelIds: [LBL_2],
      deletedLabelIds: [LBL_1],
      isFullReplace: true,
    });

    const [withLabel, addLabelPatches, removeLabelInversePatches] = produceWithPatches<
      DataState,
      DataState
    >(createEmptyDataState(), (draft) => {
      createLabelCommand.run(draft, { id: LBL_1, name: "Bug", color: "red" });
    });

    const addEvent = extractChangeEvent(
      createEmptyDataState(),
      withLabel,
      addLabelPatches,
      false,
    );
    expect(addEvent.changedLabelIds).toEqual([LBL_1]);
    expect(addEvent.deletedLabelIds).toEqual([]);

    const removeEvent = extractChangeEvent(
      withLabel,
      createEmptyDataState(),
      removeLabelInversePatches,
      false,
    );
    expect(removeEvent.changedLabelIds).toEqual([]);
    expect(removeEvent.deletedLabelIds).toEqual([LBL_1]);
  });

  it("stops coalescing after COALESCE_WINDOW_MS and clears any non-empty future stack on push", () => {
    let history = createEmptyHistory();
    history = pushHistoryEntry(
      history,
      {
        label: "Update TRK-1",
        patches: [{ op: "replace", path: ["issues", ISS_1, "title"], value: "AB" }],
        inversePatches: [
          { op: "replace", path: ["issues", ISS_1, "title"], value: "A" },
        ],
        issueIds: [ISS_1],
        timestamp: 1_000,
        coalesceKey: `${ISS_1}:title`,
      },
      true,
    );

    const expiredHistory = pushHistoryEntry(
      {
        past: history.past,
        future: [
          {
            label: "Stale redo",
            patches: [],
            inversePatches: [],
            issueIds: [ISS_2],
            timestamp: 900,
          },
        ],
      },
      {
        label: "Update TRK-1",
        patches: [{ op: "replace", path: ["issues", ISS_1, "title"], value: "ABC" }],
        inversePatches: [
          { op: "replace", path: ["issues", ISS_1, "title"], value: "AB" },
        ],
        issueIds: [ISS_1],
        timestamp: 1_000 + COALESCE_WINDOW_MS + 1,
        coalesceKey: `${ISS_1}:title`,
      },
      true,
    );

    expect(expiredHistory.past).toHaveLength(2);
    expect(expiredHistory.future).toHaveLength(0);
  });

  it("truncates history.future from the first conflicting entry onward for both ID and key collisions", () => {
    const withChainedFuture = {
      past: [],
      future: [
        {
          label: "Independent earlier redo",
          patches: [
            {
              op: "replace" as const,
              path: ["issues", ISS_2, "priority"],
              value: "low",
            },
          ],
          inversePatches: [
            {
              op: "replace" as const,
              path: ["issues", ISS_2, "priority"],
              value: "none",
            },
          ],
          issueIds: [ISS_2],
          timestamp: 100,
        },
        {
          label: "Conflicting create TRK-1",
          patches: [
            {
              op: "add" as const,
              path: ["issues", ISS_1],
              value: { id: ISS_1, key: "TRK-1" },
            },
          ],
          inversePatches: [{ op: "remove" as const, path: ["issues", ISS_1] }],
          issueIds: [ISS_1],
          timestamp: 200,
        },
        {
          label: "Subsequent dependent redo",
          patches: [
            {
              op: "replace" as const,
              path: ["issues", ISS_2, "priority"],
              value: "high",
            },
          ],
          inversePatches: [
            {
              op: "replace" as const,
              path: ["issues", ISS_2, "priority"],
              value: "low",
            },
          ],
          issueIds: [ISS_2],
          timestamp: 300,
        },
      ],
    };

    const prunedByKey = pruneConflictingHistory(
      withChainedFuture,
      new Set(),
      new Set(["TRK-1"]),
    );
    expect(prunedByKey.future.map((e) => e.label)).toEqual([
      "Independent earlier redo",
    ]);

    const prunedFromZero = pruneConflictingHistory(withChainedFuture, new Set([ISS_2]));
    expect(prunedFromZero.future).toHaveLength(0);
  });
});
