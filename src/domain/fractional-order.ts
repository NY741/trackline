import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

import type { IssueId } from "./ids.ts";
import { type DomainError, err, ok, type Result } from "./result.ts";
import type { Issue, Status } from "./types.ts";

export function compareOrderKeys(a: string, b: string): -1 | 0 | 1 {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

export function initialOrderKey(): string {
  return generateKeyBetween(null, null);
}

const BASE_62_PATTERN = /^[0-9A-Za-z]+$/;

export function isValidOrderKey(key: string): boolean {
  if (!BASE_62_PATTERN.test(key)) {
    return false;
  }
  try {
    generateKeyBetween(key, null);
    return true;
  } catch {
    return false;
  }
}

function validateOrderBounds(
  after: string | null,
  before: string | null,
): DomainError | null {
  if (after !== null && !isValidOrderKey(after)) {
    return {
      code: "INVALID_ORDER_KEY",
      message: `Invalid lower-bound fractional order key "${after}".`,
    };
  }
  if (before !== null && !isValidOrderKey(before)) {
    return {
      code: "INVALID_ORDER_KEY",
      message: `Invalid upper-bound fractional order key "${before}".`,
    };
  }
  if (after !== null && before !== null && compareOrderKeys(after, before) >= 0) {
    return {
      code: "INVALID_ORDER_BOUNDS",
      message: `Expected lower bound "${after}" to sort strictly before upper bound "${before}".`,
    };
  }
  return null;
}

export function betweenOrderKeys(
  after: string | null,
  before: string | null,
): Result<string> {
  const boundsError = validateOrderBounds(after, before);
  if (boundsError !== null) {
    return err(boundsError);
  }
  return ok(generateKeyBetween(after, before));
}

export function betweenOrderKeysN(
  after: string | null,
  before: string | null,
  count: number,
): Result<string[]> {
  if (!Number.isInteger(count) || count < 0) {
    return err({
      code: "VALIDATION_ERROR",
      message: `Expected non-negative integer key count, received ${String(count)}.`,
    });
  }
  const boundsError = validateOrderBounds(after, before);
  if (boundsError !== null) {
    return err(boundsError);
  }
  if (count === 0) {
    return ok([]);
  }
  return ok(generateNKeysBetween(after, before, count));
}

export function nextOrderForStatus(
  issues: Readonly<Record<IssueId, Issue>>,
  status: Status,
  excludeIds?: ReadonlySet<IssueId>,
): string {
  let maxOrder: string | null = null;
  for (const issue of Object.values(issues)) {
    if (issue.status !== status) {
      continue;
    }
    if (excludeIds?.has(issue.id) === true) {
      continue;
    }
    if (maxOrder === null || compareOrderKeys(maxOrder, issue.order) < 0) {
      maxOrder = issue.order;
    }
  }
  return generateKeyBetween(maxOrder, null);
}
