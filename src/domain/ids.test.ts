import { describe, expect, it } from "vitest";

import {
  formatIssueKey,
  parseIssueId,
  parseIssueKeyNumber,
  parseLabelId,
  parseMemberId,
  parseSprintId,
} from "./ids.ts";
import { createEmptyDataState, findCurrentSprint, type Sprint } from "./types.ts";

describe("Branded IDs, issue keys, and sprint queries", () => {
  it("parses and trims valid entity IDs across all four branded types", () => {
    expect(parseIssueId("  iss-101  ")).toEqual({ ok: true, value: "iss-101" });
    expect(parseLabelId("lbl-bug")).toEqual({ ok: true, value: "lbl-bug" });
    expect(parseMemberId("me")).toEqual({ ok: true, value: "me" });
    expect(parseSprintId("spr-2027-q1")).toEqual({
      ok: true,
      value: "spr-2027-q1",
    });
  });

  it("rejects empty, whitespace-containing, overly long, or control-char IDs", () => {
    expect(parseIssueId("   ").ok).toBe(false);
    expect(parseLabelId("has space").ok).toBe(false);
    expect(parseMemberId("bad\u0007id").ok).toBe(false);
    expect(parseSprintId("bad\u007fid").ok).toBe(false);
    expect(parseIssueId("x".repeat(65)).ok).toBe(false);
  });

  it("rejects prototype-property keys and C1 control characters in entity IDs", () => {
    expect(parseIssueId("__proto__").ok).toBe(false);
    expect(parseLabelId("constructor").ok).toBe(false);
    expect(parseMemberId("prototype").ok).toBe(false);
    expect(parseSprintId("bad\u0085id").ok).toBe(false);
    expect(parseIssueId("bad\u009fid").ok).toBe(false);
  });

  it("formats and parses TRK-N issue keys strictly", () => {
    expect(formatIssueKey(1)).toBe("TRK-1");
    expect(formatIssueKey(123)).toBe("TRK-123");

    expect(parseIssueKeyNumber("TRK-1")).toEqual({ ok: true, value: 1 });
    expect(parseIssueKeyNumber("TRK-420")).toEqual({ ok: true, value: 420 });

    expect(parseIssueKeyNumber("TRK-0").ok).toBe(false);
    expect(parseIssueKeyNumber("TRK-01").ok).toBe(false);
    expect(parseIssueKeyNumber("ISS-12").ok).toBe(false);
    expect(parseIssueKeyNumber("trk-12").ok).toBe(false);
    expect(parseIssueKeyNumber("TRK-999999999999999999999").ok).toBe(false);
  });

  it("creates an empty DataState and resolves the current sprint containing nowMs", () => {
    const empty = createEmptyDataState();
    expect(empty).toEqual({
      issues: {},
      labels: {},
      members: {},
      sprints: {},
      nextIssueNumber: 1,
    });
    expect(findCurrentSprint(empty.sprints, 1_500)).toBeNull();

    const s1Result = parseSprintId("spr-1");
    const s2Result = parseSprintId("spr-2");
    if (!s1Result.ok || !s2Result.ok) {
      throw new Error("Unexpected sprint id failure");
    }

    const sprint1: Sprint = {
      id: s1Result.value,
      name: "Sprint 1",
      startDate: 1_000,
      endDate: 2_000,
    };
    const sprint2: Sprint = {
      id: s2Result.value,
      name: "Sprint 2",
      startDate: 2_001,
      endDate: 3_000,
    };
    const sprints = {
      [sprint2.id]: sprint2,
      [sprint1.id]: sprint1,
    };

    expect(findCurrentSprint(sprints, 1_000)).toEqual(sprint1);
    expect(findCurrentSprint(sprints, 2_000)).toEqual(sprint1);
    expect(findCurrentSprint(sprints, 2_500)).toEqual(sprint2);
    expect(findCurrentSprint(sprints, 5_000)).toBeNull();

    const s0Result = parseSprintId("spr-0");
    if (!s0Result.ok) {
      throw new Error("Unexpected sprint id failure");
    }
    const sprint0: Sprint = {
      id: s0Result.value,
      name: "Sprint 0",
      startDate: 1_000,
      endDate: 2_500,
    };
    const earlierSprint: Sprint = {
      id: s2Result.value,
      name: "Earlier Sprint",
      startDate: 500,
      endDate: 2_000,
    };
    expect(
      findCurrentSprint({ [sprint1.id]: sprint1, [sprint0.id]: sprint0 }, 1_500),
    ).toEqual(sprint0);
    expect(
      findCurrentSprint(
        { [sprint1.id]: sprint1, [earlierSprint.id]: earlierSprint },
        1_500,
      ),
    ).toEqual(earlierSprint);
  });
});
