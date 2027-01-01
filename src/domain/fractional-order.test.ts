import { describe, expect, it } from "vitest";

import {
  betweenOrderKeys,
  betweenOrderKeysN,
  compareOrderKeys,
  initialOrderKey,
  isValidOrderKey,
  nextOrderForStatus,
} from "./fractional-order.ts";
import { brandIssueId } from "./ids.ts";
import type { Issue } from "./types.ts";

describe("Fractional ordering", () => {
  it("compares keys strictly by ASCII code units rather than localeCompare across case boundaries", () => {
    expect(compareOrderKeys("Z9", "a0")).toBe(-1);
    expect(compareOrderKeys("a0", "Z9")).toBe(1);
    expect(compareOrderKeys("a9", "aA")).toBe(-1);
    expect(compareOrderKeys("a0", "a0")).toBe(0);

    const beforeFirst = betweenOrderKeys(null, "a0");
    expect(beforeFirst.ok).toBe(true);
    if (!beforeFirst.ok) return;

    // Repeated prepends eventually cross into uppercase heads ("Z...");
    // ASCII sort must keep every prepended key strictly smaller.
    let cursor = "a0";
    for (let i = 0; i < 35; i += 1) {
      const prev = betweenOrderKeys(null, cursor);
      expect(prev.ok).toBe(true);
      if (!prev.ok) return;
      expect(compareOrderKeys(prev.value, cursor)).toBe(-1);
      cursor = prev.value;
    }
    expect(cursor.startsWith("Z")).toBe(true);
    expect(compareOrderKeys(cursor, "a0")).toBe(-1);
  });

  it("generates monotonic keys for start, middle, end, and N-key batches", () => {
    const first = initialOrderKey();
    expect(first).toBe("a0");
    expect(isValidOrderKey(first)).toBe(true);

    const second = betweenOrderKeys(first, null);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(compareOrderKeys(first, second.value)).toBe(-1);

    const middle = betweenOrderKeys(first, second.value);
    expect(middle.ok).toBe(true);
    if (!middle.ok) return;
    expect(compareOrderKeys(first, middle.value)).toBe(-1);
    expect(compareOrderKeys(middle.value, second.value)).toBe(-1);

    const batch = betweenOrderKeysN(first, middle.value, 4);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.value).toHaveLength(4);

    const sequence = [first, ...batch.value, middle.value, second.value];
    for (let i = 1; i < sequence.length; i += 1) {
      const prevKey = sequence[i - 1];
      const nextKey = sequence[i];
      if (prevKey === undefined || nextKey === undefined) {
        throw new Error("Unexpected undefined key");
      }
      expect(compareOrderKeys(prevKey, nextKey)).toBe(-1);
    }

    expect(betweenOrderKeysN(null, null, 0)).toEqual({ ok: true, value: [] });
  });

  it("rejects inverted bounds, equal bounds, malformed keys, and invalid batch counts without throwing", () => {
    expect(isValidOrderKey("")).toBe(false);
    expect(isValidOrderKey("a00")).toBe(false);
    expect(isValidOrderKey("invalid!")).toBe(false);
    expect(isValidOrderKey("a!")).toBe(false);
    expect(isValidOrderKey("a0!")).toBe(false);
    expect(isValidOrderKey("a0\u1234")).toBe(false);

    const nonBase62Bound = betweenOrderKeys("a0\u1234", "a0z");
    expect(nonBase62Bound.ok).toBe(false);
    if (!nonBase62Bound.ok) {
      expect(nonBase62Bound.error.code).toBe("INVALID_ORDER_KEY");
    }

    const inverted = betweenOrderKeys("a1", "a0");
    expect(inverted.ok).toBe(false);
    if (!inverted.ok) {
      expect(inverted.error.code).toBe("INVALID_ORDER_BOUNDS");
    }

    const equal = betweenOrderKeys("a0", "a0");
    expect(equal.ok).toBe(false);
    if (!equal.ok) {
      expect(equal.error.code).toBe("INVALID_ORDER_BOUNDS");
    }

    const badAfter = betweenOrderKeys("a00", null);
    expect(badAfter.ok).toBe(false);
    if (!badAfter.ok) {
      expect(badAfter.error.code).toBe("INVALID_ORDER_KEY");
    }

    const badBefore = betweenOrderKeys(null, "a00");
    expect(badBefore.ok).toBe(false);
    if (!badBefore.ok) {
      expect(badBefore.error.code).toBe("INVALID_ORDER_KEY");
    }

    expect(betweenOrderKeysN("a1", "a0", 2).ok).toBe(false);
    expect(betweenOrderKeysN("a0", null, -1).ok).toBe(false);
    expect(betweenOrderKeysN("a0", null, 1.5).ok).toBe(false);
    expect(betweenOrderKeysN("a00", null, 2).ok).toBe(false);
  });

  it("computes nextOrderForStatus at the tail of the target status column while respecting excludeIds", () => {
    const id1 = brandIssueId("iss-1");
    const id2 = brandIssueId("iss-2");
    const id3 = brandIssueId("iss-3");

    const baseIssue = (
      id: typeof id1,
      status: Issue["status"],
      order: string,
    ): Issue => ({
      id,
      key: "TRK-1",
      title: "Issue",
      description: "",
      status,
      priority: "none",
      labelIds: [],
      assigneeId: null,
      sprintId: null,
      order,
      createdAt: 1,
      updatedAt: 1,
    });

    const issues = {
      [id1]: baseIssue(id1, "todo", "a0"),
      [id2]: baseIssue(id2, "todo", "a2"),
      [id3]: baseIssue(id3, "done", "a9"),
    };

    expect(nextOrderForStatus(issues, "in_progress")).toBe("a0");

    const nextTodo = nextOrderForStatus(issues, "todo");
    expect(compareOrderKeys("a2", nextTodo)).toBe(-1);

    const nextTodoExcludingId2 = nextOrderForStatus(issues, "todo", new Set([id2]));
    expect(compareOrderKeys("a0", nextTodoExcludingId2)).toBe(-1);
    expect(compareOrderKeys(nextTodoExcludingId2, "a2")).toBe(-1);
  });
});
