import { err, ok, type Result } from "./result.ts";

export type IssueId = string & { readonly __brand: "IssueId" };
export type LabelId = string & { readonly __brand: "LabelId" };
export type MemberId = string & { readonly __brand: "MemberId" };
export type SprintId = string & { readonly __brand: "SprintId" };

export const ISSUE_KEY_PREFIX = "TRK" as const;
const ENTITY_ID_MAX_LENGTH = 64;
const ISSUE_KEY_PATTERN = /^TRK-([1-9]\d*)$/;
const FORBIDDEN_ENTITY_IDS = new Set(["__proto__", "constructor", "prototype"]);

export function isValidEntityIdToken(trimmed: string): boolean {
  if (
    trimmed.length === 0 ||
    trimmed.length > ENTITY_ID_MAX_LENGTH ||
    FORBIDDEN_ENTITY_IDS.has(trimmed)
  ) {
    return false;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f) || /\s/.test(trimmed[i] ?? "")) {
      return false;
    }
  }
  return true;
}

export function brandIssueId(validatedId: string): IssueId {
  return validatedId as IssueId;
}

export function brandLabelId(validatedId: string): LabelId {
  return validatedId as LabelId;
}

export function brandMemberId(validatedId: string): MemberId {
  return validatedId as MemberId;
}

export function brandSprintId(validatedId: string): SprintId {
  return validatedId as SprintId;
}

function parseBrandedId<T extends string>(
  raw: string,
  kind: string,
  brandFn: (validated: string) => T,
): Result<T> {
  const trimmed = raw.trim();
  if (!isValidEntityIdToken(trimmed)) {
    return err({
      code: "INVALID_ID",
      message: `${kind} must be 1..${String(ENTITY_ID_MAX_LENGTH)} non-whitespace printable characters.`,
    });
  }
  return ok(brandFn(trimmed));
}

export function parseIssueId(raw: string): Result<IssueId> {
  return parseBrandedId(raw, "IssueId", brandIssueId);
}

export function parseLabelId(raw: string): Result<LabelId> {
  return parseBrandedId(raw, "LabelId", brandLabelId);
}

export function parseMemberId(raw: string): Result<MemberId> {
  return parseBrandedId(raw, "MemberId", brandMemberId);
}

export function parseSprintId(raw: string): Result<SprintId> {
  return parseBrandedId(raw, "SprintId", brandSprintId);
}

export function formatIssueKey(issueNumber: number): string {
  return `${ISSUE_KEY_PREFIX}-${String(issueNumber)}`;
}

export function parseIssueKeyNumber(key: string): Result<number> {
  const match = ISSUE_KEY_PATTERN.exec(key);
  const digits = match?.[1];
  if (digits === undefined) {
    return err({
      code: "INVALID_ISSUE_KEY",
      message: `Issue key "${key}" must match TRK-<positive integer>.`,
    });
  }
  const parsed = Number(digits);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return err({
      code: "INVALID_ISSUE_KEY",
      message: `Issue key "${key}" exceeds safe integer bounds.`,
    });
  }
  return ok(parsed);
}
