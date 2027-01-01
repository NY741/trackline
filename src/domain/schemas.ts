import { z } from "zod";

import { isValidOrderKey } from "./fractional-order.ts";
import {
  brandIssueId,
  brandLabelId,
  brandMemberId,
  brandSprintId,
  type IssueId,
  isValidEntityIdToken,
  type LabelId,
  type MemberId,
  parseIssueKeyNumber,
  type SprintId,
} from "./ids.ts";
import { err, ok, type Result } from "./result.ts";
import {
  type DataState,
  type Issue,
  ISSUE_TITLE_MAX_LENGTH,
  type Label,
  LABEL_NAME_MAX_LENGTH,
  type Member,
  MEMBER_NAME_MAX_LENGTH,
  PRIORITIES,
  type Sprint,
  SPRINT_NAME_MAX_LENGTH,
  STATUSES,
} from "./types.ts";

const LABEL_COLOR_TOKEN_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;

export function isValidLabelColorToken(value: string): boolean {
  return LABEL_COLOR_TOKEN_PATTERN.test(value);
}

export const issueIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid IssueId")
  .transform((val): IssueId => brandIssueId(val));

export const labelIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid LabelId")
  .transform((val): LabelId => brandLabelId(val));

export const memberIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid MemberId")
  .transform((val): MemberId => brandMemberId(val));

export const sprintIdSchema = z
  .string()
  .trim()
  .refine(isValidEntityIdToken, "Invalid SprintId")
  .transform((val): SprintId => brandSprintId(val));

export const statusSchema = z.enum(STATUSES);
export const prioritySchema = z.enum(PRIORITIES);

export const orderKeySchema = z
  .string()
  .refine(isValidOrderKey, "Invalid fractional order key");

export const issueKeySchema = z
  .string()
  .refine((val) => parseIssueKeyNumber(val).ok, "Invalid issue key (expected TRK-<N>)");

export const labelColorSchema = z
  .string()
  .refine(
    isValidLabelColorToken,
    "Invalid label color token (expected lowercase token identifier)",
  );

const epochMsSchema = z.number().int().nonnegative();

export const labelSchema: z.ZodType<Label> = z.object({
  id: labelIdSchema,
  name: z
    .string()
    .trim()
    .min(1, "Label name cannot be empty")
    .max(LABEL_NAME_MAX_LENGTH),
  color: labelColorSchema,
});

export const memberSchema: z.ZodType<Member> = z.object({
  id: memberIdSchema,
  name: z
    .string()
    .trim()
    .min(1, "Member name cannot be empty")
    .max(MEMBER_NAME_MAX_LENGTH),
  avatarUrl: z.string().trim().min(1).max(500).nullable(),
});

export const sprintSchema: z.ZodType<Sprint> = z
  .object({
    id: sprintIdSchema,
    name: z
      .string()
      .trim()
      .min(1, "Sprint name cannot be empty")
      .max(SPRINT_NAME_MAX_LENGTH),
    startDate: epochMsSchema,
    endDate: epochMsSchema,
  })
  .superRefine((sprint, ctx) => {
    if (sprint.endDate < sprint.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "Sprint endDate must be greater than or equal to startDate.",
      });
    }
  });

export const issueSchema: z.ZodType<Issue> = z
  .object({
    id: issueIdSchema,
    key: issueKeySchema,
    title: z
      .string()
      .min(1, "Issue title cannot be empty")
      .max(ISSUE_TITLE_MAX_LENGTH)
      .refine((val) => val.trim().length > 0, "Issue title cannot be blank"),
    description: z.string(),
    status: statusSchema,
    priority: prioritySchema,
    labelIds: z.array(labelIdSchema),
    assigneeId: memberIdSchema.nullable(),
    sprintId: sprintIdSchema.nullable(),
    order: orderKeySchema,
    createdAt: epochMsSchema,
    updatedAt: epochMsSchema,
  })
  .superRefine((issue, ctx) => {
    if (issue.updatedAt < issue.createdAt) {
      ctx.addIssue({
        code: "custom",
        path: ["updatedAt"],
        message: "Issue updatedAt must be greater than or equal to createdAt.",
      });
    }
    const seenLabels = new Set<LabelId>();
    for (let index = 0; index < issue.labelIds.length; index += 1) {
      const labelId = issue.labelIds[index];
      if (labelId === undefined) continue;
      if (seenLabels.has(labelId)) {
        ctx.addIssue({
          code: "custom",
          path: ["labelIds", index],
          message: `Duplicate labelId "${labelId}" on issue "${issue.id}".`,
        });
      }
      seenLabels.add(labelId);
    }
  });

function checkEntityMapKeys(
  record: Readonly<Record<string, { readonly id: string }>>,
  collectionName: "labels" | "members" | "sprints" | "issues",
  entityLabel: string,
  ctx: z.RefinementCtx,
): void {
  for (const [mapKey, entity] of Object.entries(record)) {
    if (entity.id !== mapKey) {
      ctx.addIssue({
        code: "custom",
        path: [collectionName, mapKey, "id"],
        message: `${entityLabel} map key "${mapKey}" does not match ${entityLabel.toLowerCase()}.id "${entity.id}".`,
      });
    }
  }
}

export const dataStateSchema: z.ZodType<DataState> = z
  .object({
    issues: z.record(issueIdSchema, issueSchema),
    labels: z.record(labelIdSchema, labelSchema),
    members: z.record(memberIdSchema, memberSchema),
    sprints: z.record(sprintIdSchema, sprintSchema),
    nextIssueNumber: z.number().int().min(1),
  })
  .superRefine((state, ctx) => {
    checkEntityMapKeys(state.labels, "labels", "Label", ctx);
    checkEntityMapKeys(state.members, "members", "Member", ctx);
    checkEntityMapKeys(state.sprints, "sprints", "Sprint", ctx);
    checkEntityMapKeys(state.issues, "issues", "Issue", ctx);

    const seenKeys = new Set<string>();
    let maxIssueKeyNumber = 0;

    for (const [mapKey, issue] of Object.entries(state.issues)) {
      if (seenKeys.has(issue.key)) {
        ctx.addIssue({
          code: "custom",
          path: ["issues", mapKey, "key"],
          message: `Duplicate issue key "${issue.key}" in workspace.`,
        });
      }
      seenKeys.add(issue.key);

      const keyNumber = parseIssueKeyNumber(issue.key);
      if (keyNumber.ok && keyNumber.value > maxIssueKeyNumber) {
        maxIssueKeyNumber = keyNumber.value;
      }

      for (let i = 0; i < issue.labelIds.length; i += 1) {
        const labelId = issue.labelIds[i];
        if (labelId !== undefined && !Object.hasOwn(state.labels, labelId)) {
          ctx.addIssue({
            code: "custom",
            path: ["issues", mapKey, "labelIds", i],
            message: `Issue "${issue.key}" references missing label "${labelId}".`,
          });
        }
      }

      if (
        issue.assigneeId !== null &&
        !Object.hasOwn(state.members, issue.assigneeId)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["issues", mapKey, "assigneeId"],
          message: `Issue "${issue.key}" references missing member "${issue.assigneeId}".`,
        });
      }

      if (issue.sprintId !== null && !Object.hasOwn(state.sprints, issue.sprintId)) {
        ctx.addIssue({
          code: "custom",
          path: ["issues", mapKey, "sprintId"],
          message: `Issue "${issue.key}" references missing sprint "${issue.sprintId}".`,
        });
      }
    }

    if (state.nextIssueNumber <= maxIssueKeyNumber) {
      ctx.addIssue({
        code: "custom",
        path: ["nextIssueNumber"],
        message: `nextIssueNumber (${String(state.nextIssueNumber)}) must be greater than highest existing issue key TRK-${String(maxIssueKeyNumber)}.`,
      });
    }
  });

function parseWithSchema<T>(schema: z.ZodType<T>, input: unknown): Result<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return ok(parsed.data);
  }
  const firstIssue = parsed.error.issues[0];
  const normalizedPath =
    firstIssue?.path.map((segment) =>
      typeof segment === "symbol" ? String(segment) : segment,
    ) ?? [];
  return err({
    code: "VALIDATION_ERROR",
    message: firstIssue?.message ?? "Schema validation failed.",
    path: normalizedPath,
  });
}

export function parseIssue(input: unknown): Result<Issue> {
  return parseWithSchema(issueSchema, input);
}

export function parseLabel(input: unknown): Result<Label> {
  return parseWithSchema(labelSchema, input);
}

export function parseMember(input: unknown): Result<Member> {
  return parseWithSchema(memberSchema, input);
}

export function parseSprint(input: unknown): Result<Sprint> {
  return parseWithSchema(sprintSchema, input);
}

export function parseDataState(input: unknown): Result<DataState> {
  return parseWithSchema(dataStateSchema, input);
}
