import { enablePatches, produceWithPatches } from "immer";
import { beforeAll, describe, expect, it } from "vitest";

import {
  brandIssueId,
  brandLabelId,
  brandMemberId,
  brandSprintId,
  bulkDeleteIssuesCommand,
  bulkMoveIssuesCommand,
  bulkUpdateIssuesCommand,
  type Command,
  compareOrderKeys,
  createEmptyDataState,
  createIssueCommand,
  createLabelCommand,
  type DataState,
  deleteIssueCommand,
  moveIssueCommand,
  parseDataState,
  replaceAllDataCommand,
  updateIssueCommand,
} from "./index.ts";

beforeAll(() => {
  enablePatches();
});

const LBL_BUG = brandLabelId("lbl-bug");
const LBL_UX = brandLabelId("lbl-ux");
const MEM_ME = brandMemberId("me");
const SPR_1 = brandSprintId("spr-1");
const ISS_1 = brandIssueId("iss-1");
const ISS_2 = brandIssueId("iss-2");
const ISS_3 = brandIssueId("iss-3");

function createSeededState(): DataState {
  const base = createEmptyDataState();
  base.labels[LBL_BUG] = { id: LBL_BUG, name: "Bug", color: "red" };
  base.labels[LBL_UX] = { id: LBL_UX, name: "UX", color: "violet" };
  base.members[MEM_ME] = { id: MEM_ME, name: "Alex Rivera", avatarUrl: null };
  base.sprints[SPR_1] = {
    id: SPR_1,
    name: "Sprint 1",
    startDate: 1_000,
    endDate: 9_000,
  };
  return base;
}

function runCmd<P>(state: DataState, cmd: Command<P>, payload: P) {
  const [next, patches, inversePatches] = produceWithPatches<DataState, DataState>(
    state,
    (draft) => {
      cmd.run(draft, payload);
    },
  );
  expect(parseDataState(next).ok).toBe(true);
  return { next, patches, inversePatches };
}

describe("Pure domain commands", () => {
  it("creates issues with sequential TRK-N keys, default fields, and column-tail fractional ordering", () => {
    const s0 = createSeededState();
    expect(createIssueCommand.label({ id: ISS_1, title: "First", now: 100 }, s0)).toBe(
      "Create TRK-1",
    );

    const { next: s1, patches } = runCmd(s0, createIssueCommand, {
      id: ISS_1,
      title: "  First issue  ",
      labelIds: [LBL_BUG, LBL_BUG],
      assigneeId: MEM_ME,
      sprintId: SPR_1,
      now: 100,
    });
    expect(patches.length).toBeGreaterThan(0);
    expect(s1.nextIssueNumber).toBe(2);
    expect(s1.issues[ISS_1]).toEqual({
      id: ISS_1,
      key: "TRK-1",
      title: "First issue",
      description: "",
      status: "backlog",
      priority: "none",
      labelIds: [LBL_BUG],
      assigneeId: MEM_ME,
      sprintId: SPR_1,
      order: "a0",
      createdAt: 100,
      updatedAt: 100,
    });

    const { next: s2 } = runCmd(s1, createIssueCommand, {
      id: ISS_2,
      title: "Second issue",
      now: 200,
    });
    const first = s2.issues[ISS_1];
    const second = s2.issues[ISS_2];
    if (!first || !second) throw new Error("Missing created issues");
    expect(second.key).toBe("TRK-2");
    expect(compareOrderKeys(first.order, second.order)).toBe(-1);
  });

  it("no-ops createIssue on duplicate ID, blank/overlong title, invalid order, or dangling references", () => {
    const { next: s1 } = runCmd(createSeededState(), createIssueCommand, {
      id: ISS_1,
      title: "Valid",
      now: 100,
    });

    expect(
      runCmd(s1, createIssueCommand, { id: ISS_1, title: "Dup", now: 200 }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, { id: ISS_2, title: "   ", now: 200 }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, {
        id: ISS_2,
        title: "x".repeat(201),
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, {
        id: ISS_2,
        title: "Bad order",
        order: "a00",
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s1, createIssueCommand, {
        id: ISS_2,
        title: "Bad assignee",
        assigneeId: brandMemberId("ghost"),
        now: 200,
      }).patches,
    ).toHaveLength(0);
  });

  it("updates issue fields, exposes coalesceKey only for single text fields, relocates order on status change, and no-ops when unchanged", () => {
    let state = createSeededState();
    state = runCmd(state, createIssueCommand, {
      id: ISS_1,
      title: "Draft ",
      status: "todo",
      now: 100,
    }).next;
    state = runCmd(state, createIssueCommand, {
      id: ISS_2,
      title: "Already done",
      status: "done",
      now: 110,
    }).next;

    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { title: "Draft title" },
        now: 120,
      }),
    ).toBe(`${ISS_1}:title`);
    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { description: "Body" },
        now: 120,
      }),
    ).toBe(`${ISS_1}:description`);
    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { title: "Both", description: "Body" },
        now: 120,
      }),
    ).toBeUndefined();
    expect(
      updateIssueCommand.coalesceKey?.({
        id: ISS_1,
        patch: { priority: "high" },
        now: 120,
      }),
    ).toBeUndefined();

    // Preserves trailing space during live typing while updating updatedAt
    const typed = runCmd(state, updateIssueCommand, {
      id: ISS_1,
      patch: { title: "Draft " },
      now: 130,
    });
    expect(typed.next.issues[ISS_1]?.title).toBe("Draft ");

    // Identical value must emit zero patches and keep updatedAt untouched
    const noopSame = runCmd(typed.next, updateIssueCommand, {
      id: ISS_1,
      patch: { title: "Draft ", status: "todo" },
      now: 999,
    });
    expect(noopSame.patches).toHaveLength(0);
    expect(noopSame.next.issues[ISS_1]?.updatedAt).toBe(130);

    // Changing status via issue/update assigns a fresh order after existing "done" items
    const movedViaUpdate = runCmd(typed.next, updateIssueCommand, {
      id: ISS_1,
      patch: {
        status: "done",
        priority: "urgent",
        labelIds: [LBL_UX],
        assigneeId: MEM_ME,
        sprintId: SPR_1,
        description: "Shipped",
      },
      now: 300,
    });
    const done1 = movedViaUpdate.next.issues[ISS_1];
    const done2 = movedViaUpdate.next.issues[ISS_2];
    if (!done1 || !done2) throw new Error("Missing updated issues");
    expect(done1.status).toBe("done");
    expect(compareOrderKeys(done2.order, done1.order)).toBe(-1);
    expect(
      updateIssueCommand.label(
        { id: ISS_1, patch: { priority: "low" }, now: 310 },
        movedViaUpdate.next,
      ),
    ).toBe("Update TRK-1");

    // Missing issue or invalid patch no-ops cleanly
    expect(
      runCmd(movedViaUpdate.next, updateIssueCommand, {
        id: brandIssueId("missing"),
        patch: { priority: "low" },
        now: 400,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(movedViaUpdate.next, updateIssueCommand, {
        id: ISS_1,
        patch: { title: "   " },
        now: 400,
      }).patches,
    ).toHaveLength(0);
  });

  it("moves single issues and bulk-updates / bulk-moves / deletes / bulk-deletes issues", () => {
    let state = createSeededState();
    for (const [id, title] of [
      [ISS_1, "One"],
      [ISS_2, "Two"],
      [ISS_3, "Three"],
    ] as const) {
      state = runCmd(state, createIssueCommand, {
        id,
        title,
        status: "todo",
        now: 100,
      }).next;
    }

    expect(
      moveIssueCommand.label(
        { id: ISS_1, status: "done", order: "a0", now: 200 },
        state,
      ),
    ).toBe("Move TRK-1 to Done");

    state = runCmd(state, moveIssueCommand, {
      id: ISS_1,
      status: "done",
      order: "a0",
      now: 200,
    }).next;
    expect(state.issues[ISS_1]?.status).toBe("done");

    // Moving to identical status + order is a pure no-op
    expect(
      runCmd(state, moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a0",
        now: 500,
      }).patches,
    ).toHaveLength(0);

    // Bulk update status + priority across ISS_2 and ISS_3
    const bulkUpdated = runCmd(state, bulkUpdateIssuesCommand, {
      ids: [ISS_2, ISS_3],
      patch: { status: "done", priority: "high" },
      now: 300,
    });
    expect(
      bulkUpdateIssuesCommand.label({
        ids: [ISS_2, ISS_3],
        patch: { priority: "high" },
        now: 300,
      }),
    ).toBe("Update 2 issues");
    const u1 = bulkUpdated.next.issues[ISS_1];
    const u2 = bulkUpdated.next.issues[ISS_2];
    const u3 = bulkUpdated.next.issues[ISS_3];
    if (!u1 || !u2 || !u3) throw new Error("Missing bulk-updated issues");
    expect(compareOrderKeys(u1.order, u2.order)).toBe(-1);
    expect(compareOrderKeys(u2.order, u3.order)).toBe(-1);

    // Bulk move ISS_2 and ISS_3 between null and u1.order in "done"
    const bulkMoved = runCmd(bulkUpdated.next, bulkMoveIssuesCommand, {
      ids: [ISS_2, ISS_3],
      status: "done",
      afterOrder: null,
      beforeOrder: u1.order,
      now: 400,
    });
    expect(
      bulkMoveIssuesCommand.label({
        ids: [ISS_2, ISS_3],
        status: "done",
        now: 400,
      }),
    ).toBe("Move 2 issues to Done");
    const m1 = bulkMoved.next.issues[ISS_1];
    const m2 = bulkMoved.next.issues[ISS_2];
    const m3 = bulkMoved.next.issues[ISS_3];
    if (!m1 || !m2 || !m3) throw new Error("Missing bulk-moved issues");
    expect(compareOrderKeys(m2.order, m3.order)).toBe(-1);
    expect(compareOrderKeys(m3.order, m1.order)).toBe(-1);

    // Invalid bounds in bulkMove no-ops safely
    expect(
      runCmd(bulkMoved.next, bulkMoveIssuesCommand, {
        ids: [ISS_2],
        status: "done",
        afterOrder: "a5",
        beforeOrder: "a0",
        now: 450,
      }).patches,
    ).toHaveLength(0);

    // Delete single issue and bulkDelete remaining issues
    expect(deleteIssueCommand.label({ id: ISS_1 }, bulkMoved.next)).toBe(
      "Delete TRK-1",
    );
    const afterSingleDelete = runCmd(bulkMoved.next, deleteIssueCommand, {
      id: ISS_1,
    }).next;
    expect(afterSingleDelete.issues[ISS_1]).toBeUndefined();

    expect(bulkDeleteIssuesCommand.label({ ids: [ISS_2, ISS_3] })).toBe(
      "Delete 2 issues",
    );
    const afterBulkDelete = runCmd(afterSingleDelete, bulkDeleteIssuesCommand, {
      ids: [ISS_2, ISS_3],
    }).next;
    expect(Object.keys(afterBulkDelete.issues)).toHaveLength(0);
  });

  it("creates unique labels and replaces workspace data with resetsHistory flag", () => {
    const s0 = createSeededState();
    const lblPerf = brandLabelId("lbl-perf");

    expect(
      createLabelCommand.label({
        id: lblPerf,
        name: "  Performance ",
        color: "teal",
      }),
    ).toBe("Create label Performance");

    const { next: s1 } = runCmd(s0, createLabelCommand, {
      id: lblPerf,
      name: "  Performance ",
      color: "teal",
    });
    expect(s1.labels[lblPerf]).toEqual({
      id: lblPerf,
      name: "Performance",
      color: "teal",
    });

    // Case-insensitive duplicate label name or duplicate ID no-ops
    expect(
      runCmd(s1, createLabelCommand, {
        id: brandLabelId("lbl-other"),
        name: "performance",
        color: "blue",
      }).patches,
    ).toHaveLength(0);

    // replaceAllDataCommand validates incoming data and marks resetsHistory: true
    expect(replaceAllDataCommand.resetsHistory).toBe(true);
    const fresh = createEmptyDataState();
    fresh.nextIssueNumber = 10;
    const replaced = runCmd(s1, replaceAllDataCommand, {
      data: fresh,
      reason: "Reset demo data",
    });
    expect(
      replaceAllDataCommand.label({ data: fresh, reason: "Reset demo data" }),
    ).toBe("Reset demo data");
    expect(replaceAllDataCommand.label({ data: fresh })).toBe("Replace workspace data");
    expect(replaced.next).toEqual(fresh);

    const invalidData = createEmptyDataState();
    invalidData.nextIssueNumber = 0;
    expect(
      runCmd(s1, replaceAllDataCommand, { data: invalidData }).patches,
    ).toHaveLength(0);
  });

  it("handles edge cases across create, update, move, bulk operations, delete, and label creation", () => {
    const s0 = createSeededState();

    // Label fallbacks without state + singular pluralization
    expect(createIssueCommand.label({ id: ISS_1, title: "A", now: 100 })).toBe(
      "Create issue",
    );
    expect(
      updateIssueCommand.label({
        id: ISS_1,
        patch: { priority: "low" },
        now: 100,
      }),
    ).toBe(`Update ${ISS_1}`);
    expect(
      moveIssueCommand.label({
        id: ISS_1,
        status: "todo",
        order: "a0",
        now: 100,
      }),
    ).toBe(`Move ${ISS_1} to Todo`);
    expect(deleteIssueCommand.label({ id: ISS_1 })).toBe(`Delete ${ISS_1}`);
    expect(
      bulkUpdateIssuesCommand.label({
        ids: [ISS_1],
        patch: { priority: "low" },
        now: 100,
      }),
    ).toBe("Update 1 issue");
    expect(
      bulkMoveIssuesCommand.label({ ids: [ISS_1], status: "todo", now: 100 }),
    ).toBe("Move 1 issue to Todo");
    expect(bulkDeleteIssuesCommand.label({ ids: [ISS_1] })).toBe("Delete 1 issue");

    // Create with explicit order, invalid label/sprint references, and invalid epoch
    expect(
      runCmd(s0, createIssueCommand, {
        id: ISS_1,
        title: "Missing label",
        labelIds: [brandLabelId("lbl-missing")],
        now: 100,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s0, createIssueCommand, {
        id: ISS_1,
        title: "Missing sprint",
        sprintId: brandSprintId("spr-missing"),
        now: 100,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(s0, createIssueCommand, {
        id: ISS_1,
        title: "Negative now",
        now: -1,
      }).patches,
    ).toHaveLength(0);

    let state = runCmd(s0, createIssueCommand, {
      id: ISS_1,
      title: "Explicit order",
      order: "a2",
      labelIds: [LBL_BUG],
      now: 100,
    }).next;
    expect(state.issues[ISS_1]?.order).toBe("a2");
    state = runCmd(state, createIssueCommand, {
      id: ISS_2,
      title: "Second",
      now: 100,
    }).next;

    // Update: same-length different label array, pre-createdAt timestamp, invalid refs
    const relabeled = runCmd(state, updateIssueCommand, {
      id: ISS_1,
      patch: { labelIds: [LBL_UX] },
      now: 150,
    });
    expect(relabeled.next.issues[ISS_1]?.labelIds).toEqual([LBL_UX]);
    expect(
      runCmd(relabeled.next, updateIssueCommand, {
        id: ISS_1,
        patch: { labelIds: [LBL_UX] },
        now: 160,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(relabeled.next, updateIssueCommand, {
        id: ISS_1,
        patch: { priority: "high" },
        now: 50,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(relabeled.next, updateIssueCommand, {
        id: ISS_1,
        patch: { assigneeId: brandMemberId("missing") },
        now: 200,
      }).patches,
    ).toHaveLength(0);

    // Move: missing issue, invalid order, or timestamp < createdAt no-ops
    expect(
      runCmd(relabeled.next, moveIssueCommand, {
        id: brandIssueId("missing"),
        status: "done",
        order: "a0",
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(relabeled.next, moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a00",
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(relabeled.next, moveIssueCommand, {
        id: ISS_1,
        status: "done",
        order: "a0",
        now: 50,
      }).patches,
    ).toHaveLength(0);

    // Bulk update no-op cases & non-status updates & duplicate IDs
    expect(
      runCmd(relabeled.next, bulkUpdateIssuesCommand, {
        ids: [],
        patch: { priority: "low" },
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(relabeled.next, bulkUpdateIssuesCommand, {
        ids: [ISS_1],
        patch: { title: "   " },
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(relabeled.next, bulkUpdateIssuesCommand, {
        ids: [ISS_1],
        patch: { sprintId: brandSprintId("missing") },
        now: 200,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(relabeled.next, bulkUpdateIssuesCommand, {
        ids: [brandIssueId("missing")],
        patch: { priority: "low" },
        now: 200,
      }).patches,
    ).toHaveLength(0);
    const bulkPriorityOnly = runCmd(relabeled.next, bulkUpdateIssuesCommand, {
      ids: [ISS_1, ISS_1, ISS_2],
      patch: { priority: "medium" },
      now: 250,
    });
    expect(bulkPriorityOnly.next.issues[ISS_1]?.priority).toBe("medium");
    expect(bulkPriorityOnly.next.issues[ISS_2]?.priority).toBe("medium");

    // Bulk move without explicit bounds appends to column tail; empty/missing no-ops
    expect(
      runCmd(bulkPriorityOnly.next, bulkMoveIssuesCommand, {
        ids: [],
        status: "in_progress",
        now: 300,
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(bulkPriorityOnly.next, bulkMoveIssuesCommand, {
        ids: [brandIssueId("missing")],
        status: "in_progress",
        now: 300,
      }).patches,
    ).toHaveLength(0);
    const bulkTailMoved = runCmd(bulkPriorityOnly.next, bulkMoveIssuesCommand, {
      ids: [ISS_1, ISS_1, ISS_2],
      status: "in_progress",
      now: 300,
    });
    const t1 = bulkTailMoved.next.issues[ISS_1];
    const t2 = bulkTailMoved.next.issues[ISS_2];
    if (!t1 || !t2) throw new Error("Missing bulk-tail moved issues");
    expect(t1.status).toBe("in_progress");
    expect(t2.status).toBe("in_progress");
    expect(compareOrderKeys(t1.order, t2.order)).toBe(-1);

    // Delete & bulkDelete missing IDs no-op cleanly
    expect(
      runCmd(bulkTailMoved.next, deleteIssueCommand, {
        id: brandIssueId("missing"),
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(bulkTailMoved.next, bulkDeleteIssuesCommand, {
        ids: [brandIssueId("missing")],
      }).patches,
    ).toHaveLength(0);

    // Label validation no-ops (duplicate ID, blank name, invalid color)
    expect(
      runCmd(bulkTailMoved.next, createLabelCommand, {
        id: LBL_BUG,
        name: "Another",
        color: "blue",
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(bulkTailMoved.next, createLabelCommand, {
        id: brandLabelId("lbl-empty"),
        name: "   ",
        color: "blue",
      }).patches,
    ).toHaveLength(0);
    expect(
      runCmd(bulkTailMoved.next, createLabelCommand, {
        id: brandLabelId("lbl-bad-color"),
        name: "Good",
        color: "NOT_VALID",
      }).patches,
    ).toHaveLength(0);
  });

  it("safely no-ops without throwing on prototype-property issue IDs", () => {
    const state = createSeededState();
    const protoId = brandIssueId("__proto__");
    const toStringId = brandIssueId("toString");

    expect(
      runCmd(state, createIssueCommand, {
        id: protoId,
        title: "Proto issue",
        now: 100,
      }).patches,
    ).toHaveLength(0);

    for (const badId of [protoId, toStringId]) {
      expect(
        runCmd(state, updateIssueCommand, {
          id: badId,
          patch: { priority: "high" },
          now: 200,
        }).patches,
      ).toHaveLength(0);
      expect(
        runCmd(state, moveIssueCommand, {
          id: badId,
          status: "done",
          order: "a0",
          now: 200,
        }).patches,
      ).toHaveLength(0);
      expect(
        runCmd(state, bulkUpdateIssuesCommand, {
          ids: [badId],
          patch: { priority: "low" },
          now: 200,
        }).patches,
      ).toHaveLength(0);
      expect(
        runCmd(state, bulkMoveIssuesCommand, {
          ids: [badId],
          status: "done",
          now: 200,
        }).patches,
      ).toHaveLength(0);
      expect(runCmd(state, deleteIssueCommand, { id: badId }).patches).toHaveLength(0);
      expect(
        updateIssueCommand.label(
          { id: badId, patch: { priority: "high" }, now: 200 },
          state,
        ),
      ).toBe(`Update ${badId}`);
      expect(
        moveIssueCommand.label(
          { id: badId, status: "done", order: "a0", now: 200 },
          state,
        ),
      ).toBe(`Move ${badId} to Done`);
      expect(deleteIssueCommand.label({ id: badId }, state)).toBe(`Delete ${badId}`);
    }
  });
});
