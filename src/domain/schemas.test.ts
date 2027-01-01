import { describe, expect, it } from "vitest";

import { brandIssueId, brandLabelId, brandMemberId, brandSprintId } from "./ids.ts";
import {
  isValidLabelColorToken,
  parseDataState,
  parseIssue,
  parseLabel,
  parseMember,
  parseSprint,
} from "./schemas.ts";
import type { DataState } from "./types.ts";

function buildValidWorkspace(): DataState {
  const lblBug = brandLabelId("lbl-bug");
  const memMe = brandMemberId("me");
  const spr1 = brandSprintId("spr-1");
  const iss1 = brandIssueId("iss-1");

  return {
    labels: {
      [lblBug]: { id: lblBug, name: "Bug", color: "red" },
    },
    members: {
      [memMe]: { id: memMe, name: "Alex Rivera", avatarUrl: null },
    },
    sprints: {
      [spr1]: {
        id: spr1,
        name: "Sprint 1",
        startDate: 1_700_000_000_000,
        endDate: 1_701_209_600_000,
      },
    },
    issues: {
      [iss1]: {
        id: iss1,
        key: "TRK-1",
        title: "Keyboard navigation on issue rows",
        description: "Support **J/K** roving focus.",
        status: "todo",
        priority: "high",
        labelIds: [lblBug],
        assigneeId: memMe,
        sprintId: spr1,
        order: "a0",
        createdAt: 1_700_000_100_000,
        updatedAt: 1_700_000_200_000,
      },
    },
    nextIssueNumber: 2,
  };
}

describe("Domain Zod schemas & workspace invariants", () => {
  it("validates individual entities and returns branded domain objects", () => {
    const workspace = buildValidWorkspace();
    const issue = Object.values(workspace.issues)[0];
    const label = Object.values(workspace.labels)[0];
    const member = Object.values(workspace.members)[0];
    const sprint = Object.values(workspace.sprints)[0];

    expect(parseIssue(issue)).toEqual({ ok: true, value: issue });
    expect(parseLabel(label)).toEqual({ ok: true, value: label });
    expect(parseMember(member)).toEqual({ ok: true, value: member });
    expect(parseSprint(sprint)).toEqual({ ok: true, value: sprint });
    expect(parseDataState(workspace)).toEqual({ ok: true, value: workspace });
  });

  it("rejects invalid entity fields without throwing", () => {
    expect(isValidLabelColorToken("blue")).toBe(true);
    expect(isValidLabelColorToken("accent-blue")).toBe(true);
    expect(isValidLabelColorToken("BAD COLOR!")).toBe(false);

    const workspace = buildValidWorkspace();
    const baseIssue = Object.values(workspace.issues)[0];
    if (baseIssue === undefined) throw new Error("Missing fixture issue");

    expect(parseIssue({ ...baseIssue, title: "   " }).ok).toBe(false);
    expect(parseIssue({ ...baseIssue, title: "x".repeat(201) }).ok).toBe(false);
    expect(parseIssue({ ...baseIssue, key: "TRK-0" }).ok).toBe(false);
    expect(parseIssue({ ...baseIssue, order: "a00" }).ok).toBe(false);
    expect(
      parseIssue({
        ...baseIssue,
        createdAt: 2_000,
        updatedAt: 1_999,
      }).ok,
    ).toBe(false);
    expect(
      parseIssue({
        ...baseIssue,
        labelIds: [brandLabelId("lbl-1"), brandLabelId("lbl-1")],
      }).ok,
    ).toBe(false);

    expect(parseLabel({ id: "lbl-1", name: "Bug", color: "not valid css;" }).ok).toBe(
      false,
    );
    expect(parseMember({ id: "mem-1", name: "", avatarUrl: null }).ok).toBe(false);
    expect(
      parseSprint({
        id: "spr-1",
        name: "Sprint 1",
        startDate: 5_000,
        endDate: 4_000,
      }).ok,
    ).toBe(false);
  });

  it("rejects mismatched record keys vs entity.id across issues, labels, members, and sprints", () => {
    const base = buildValidWorkspace();
    const issue = Object.values(base.issues)[0];
    const label = Object.values(base.labels)[0];
    const member = Object.values(base.members)[0];
    const sprint = Object.values(base.sprints)[0];
    if (!issue || !label || !member || !sprint) {
      throw new Error("Missing fixture entities");
    }

    const wrongIssueKey = parseDataState({
      ...base,
      issues: { [brandIssueId("iss-other")]: issue },
    });
    expect(wrongIssueKey.ok).toBe(false);
    if (!wrongIssueKey.ok) {
      expect(wrongIssueKey.error.path).toEqual(["issues", "iss-other", "id"]);
    }

    expect(
      parseDataState({
        ...base,
        labels: { [brandLabelId("lbl-other")]: label },
      }).ok,
    ).toBe(false);

    expect(
      parseDataState({
        ...base,
        members: { [brandMemberId("mem-other")]: member },
      }).ok,
    ).toBe(false);

    expect(
      parseDataState({
        ...base,
        sprints: { [brandSprintId("spr-other")]: sprint },
      }).ok,
    ).toBe(false);
  });

  it("rejects duplicate issue keys, stale nextIssueNumber, and dangling foreign-key references", () => {
    const base = buildValidWorkspace();
    const firstIssue = Object.values(base.issues)[0];
    if (!firstIssue) throw new Error("Missing fixture issue");

    const iss2 = brandIssueId("iss-2");
    const duplicateKeyResult = parseDataState({
      ...base,
      nextIssueNumber: 5,
      issues: {
        ...base.issues,
        [iss2]: { ...firstIssue, id: iss2, key: "TRK-1", order: "a1" },
      },
    });
    expect(duplicateKeyResult.ok).toBe(false);
    if (!duplicateKeyResult.ok) {
      expect(duplicateKeyResult.error.message).toMatch(/Duplicate issue key/i);
    }

    const staleCounterResult = parseDataState({
      ...base,
      nextIssueNumber: 1,
    });
    expect(staleCounterResult.ok).toBe(false);
    if (!staleCounterResult.ok) {
      expect(staleCounterResult.error.path).toEqual(["nextIssueNumber"]);
    }

    const danglingLabelResult = parseDataState({
      ...base,
      issues: {
        [firstIssue.id]: {
          ...firstIssue,
          labelIds: [brandLabelId("lbl-missing")],
        },
      },
    });
    expect(danglingLabelResult.ok).toBe(false);

    const danglingAssigneeResult = parseDataState({
      ...base,
      issues: {
        [firstIssue.id]: {
          ...firstIssue,
          assigneeId: brandMemberId("mem-missing"),
        },
      },
    });
    expect(danglingAssigneeResult.ok).toBe(false);

    const danglingSprintResult = parseDataState({
      ...base,
      issues: {
        [firstIssue.id]: {
          ...firstIssue,
          sprintId: brandSprintId("spr-missing"),
        },
      },
    });
    expect(danglingSprintResult.ok).toBe(false);
  });
});
