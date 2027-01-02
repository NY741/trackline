import {
  betweenOrderKeysN,
  isValidOrderKey,
  nextOrderForStatus,
} from "./fractional-order.ts";
import {
  formatIssueKey,
  type IssueId,
  isValidEntityIdToken,
  type LabelId,
  type MemberId,
  type SprintId,
} from "./ids.ts";
import { isValidLabelColorToken, parseDataState } from "./schemas.ts";
import {
  type Command,
  type DataState,
  type Issue,
  ISSUE_TITLE_MAX_LENGTH,
  LABEL_NAME_MAX_LENGTH,
  type Priority,
  type Status,
  STATUS_LABELS,
} from "./types.ts";

export interface CreateIssuePayload {
  readonly id: IssueId;
  readonly title: string;
  readonly description?: string | undefined;
  readonly status?: Status | undefined;
  readonly priority?: Priority | undefined;
  readonly labelIds?: readonly LabelId[] | undefined;
  readonly assigneeId?: MemberId | null | undefined;
  readonly sprintId?: SprintId | null | undefined;
  readonly order?: string | undefined;
  readonly now: number;
}

export interface IssuePatch {
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly status?: Status | undefined;
  readonly priority?: Priority | undefined;
  readonly labelIds?: readonly LabelId[] | undefined;
  readonly assigneeId?: MemberId | null | undefined;
  readonly sprintId?: SprintId | null | undefined;
}

export interface UpdateIssuePayload {
  readonly id: IssueId;
  readonly patch: IssuePatch;
  readonly now: number;
}

export interface MoveIssuePayload {
  readonly id: IssueId;
  readonly status: Status;
  readonly order: string;
  readonly now: number;
}

export interface BulkUpdateIssuesPayload {
  readonly ids: readonly IssueId[];
  readonly patch: IssuePatch;
  readonly now: number;
}

export interface BulkMoveIssuesPayload {
  readonly ids: readonly IssueId[];
  readonly status: Status;
  readonly afterOrder?: string | null | undefined;
  readonly beforeOrder?: string | null | undefined;
  readonly now: number;
}

export interface DeleteIssuePayload {
  readonly id: IssueId;
}

export interface BulkDeleteIssuesPayload {
  readonly ids: readonly IssueId[];
}

export interface CreateLabelPayload {
  readonly id: LabelId;
  readonly name: string;
  readonly color: string;
}

export interface ReplaceAllDataPayload {
  readonly data: DataState;
  readonly reason?: string | undefined;
}

function getOwnIssue(
  issues: Readonly<Record<IssueId, Issue>>,
  id: IssueId,
): Issue | undefined {
  return Object.hasOwn(issues, id) ? issues[id] : undefined;
}

function pluralizeIssues(count: number): string {
  return `${String(count)} ${count === 1 ? "issue" : "issues"}`;
}

function deduplicateLabelIds(labelIds: readonly LabelId[]): LabelId[] {
  const seen = new Set<LabelId>();
  const result: LabelId[] = [];
  for (const id of labelIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

function areLabelArraysEqual(
  left: readonly LabelId[],
  right: readonly LabelId[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
      return false;
    }
  }
  return true;
}

function hasValidReferences(
  state: Readonly<DataState>,
  refs: {
    readonly labelIds?: readonly LabelId[] | undefined;
    readonly assigneeId?: MemberId | null | undefined;
    readonly sprintId?: SprintId | null | undefined;
  },
): boolean {
  if (refs.labelIds !== undefined) {
    for (const labelId of refs.labelIds) {
      if (!Object.hasOwn(state.labels, labelId)) {
        return false;
      }
    }
  }
  if (
    refs.assigneeId !== undefined &&
    refs.assigneeId !== null &&
    !Object.hasOwn(state.members, refs.assigneeId)
  ) {
    return false;
  }
  if (
    refs.sprintId !== undefined &&
    refs.sprintId !== null &&
    !Object.hasOwn(state.sprints, refs.sprintId)
  ) {
    return false;
  }
  return true;
}

function isValidLiveTitle(title: string): boolean {
  return title.trim().length > 0 && title.length <= ISSUE_TITLE_MAX_LENGTH;
}

function isValidEpochMs(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function applyIssueFields(
  issue: Issue,
  patch: IssuePatch,
  nextOrderOnStatusChange: string | undefined,
  now: number,
): boolean {
  if (now < issue.createdAt) {
    return false;
  }

  let changed = false;

  if (patch.title !== undefined && patch.title !== issue.title) {
    issue.title = patch.title;
    changed = true;
  }
  if (patch.description !== undefined && patch.description !== issue.description) {
    issue.description = patch.description;
    changed = true;
  }
  if (patch.priority !== undefined && patch.priority !== issue.priority) {
    issue.priority = patch.priority;
    changed = true;
  }
  if (patch.assigneeId !== undefined && patch.assigneeId !== issue.assigneeId) {
    issue.assigneeId = patch.assigneeId;
    changed = true;
  }
  if (patch.sprintId !== undefined && patch.sprintId !== issue.sprintId) {
    issue.sprintId = patch.sprintId;
    changed = true;
  }
  if (patch.labelIds !== undefined) {
    const deduped = deduplicateLabelIds(patch.labelIds);
    if (!areLabelArraysEqual(issue.labelIds, deduped)) {
      issue.labelIds = deduped;
      changed = true;
    }
  }
  if (patch.status !== undefined && patch.status !== issue.status) {
    issue.status = patch.status;
    if (nextOrderOnStatusChange !== undefined) {
      issue.order = nextOrderOnStatusChange;
    }
    changed = true;
  }

  if (changed) {
    issue.updatedAt = now;
  }
  return changed;
}

export const createIssueCommand: Command<CreateIssuePayload> = {
  type: "issue/create",
  label: (_payload, state) =>
    state !== undefined
      ? `Create ${formatIssueKey(state.nextIssueNumber)}`
      : "Create issue",
  run: (draft, payload) => {
    if (
      !isValidEntityIdToken(payload.id) ||
      Object.hasOwn(draft.issues, payload.id) ||
      !isValidEpochMs(payload.now)
    ) {
      return;
    }

    const trimmedTitle = payload.title.trim();
    if (trimmedTitle.length === 0 || trimmedTitle.length > ISSUE_TITLE_MAX_LENGTH) {
      return;
    }

    if (!hasValidReferences(draft, payload)) {
      return;
    }

    const status: Status = payload.status ?? "backlog";
    let order: string;
    if (payload.order !== undefined) {
      if (!isValidOrderKey(payload.order)) {
        return;
      }
      order = payload.order;
    } else {
      order = nextOrderForStatus(draft.issues, status);
    }

    const key = formatIssueKey(draft.nextIssueNumber);
    draft.nextIssueNumber += 1;

    draft.issues[payload.id] = {
      id: payload.id,
      key,
      title: trimmedTitle,
      description: payload.description ?? "",
      status,
      priority: payload.priority ?? "none",
      labelIds: deduplicateLabelIds(payload.labelIds ?? []),
      assigneeId: payload.assigneeId ?? null,
      sprintId: payload.sprintId ?? null,
      order,
      createdAt: payload.now,
      updatedAt: payload.now,
    };
  },
};

const ISSUE_PATCH_KEYS: readonly (keyof IssuePatch)[] = [
  "title",
  "description",
  "status",
  "priority",
  "labelIds",
  "assigneeId",
  "sprintId",
];

export const updateIssueCommand: Command<UpdateIssuePayload> = {
  type: "issue/update",
  label: (payload, state) =>
    `Update ${(state !== undefined ? getOwnIssue(state.issues, payload.id)?.key : undefined) ?? payload.id}`,
  coalesceKey: (payload) => {
    const definedKeys = ISSUE_PATCH_KEYS.filter(
      (key) => payload.patch[key] !== undefined,
    );

    if (definedKeys.length !== 1) {
      return undefined;
    }
    const soleKey = definedKeys[0];
    if (soleKey === "title" || soleKey === "description") {
      return `${payload.id}:${soleKey}`;
    }
    return undefined;
  },
  run: (draft, payload) => {
    const issue = getOwnIssue(draft.issues, payload.id);
    if (issue === undefined || !isValidEpochMs(payload.now)) {
      return;
    }
    if (payload.patch.title !== undefined && !isValidLiveTitle(payload.patch.title)) {
      return;
    }
    if (!hasValidReferences(draft, payload.patch)) {
      return;
    }

    const nextOrder =
      payload.patch.status !== undefined && payload.patch.status !== issue.status
        ? nextOrderForStatus(draft.issues, payload.patch.status, new Set([issue.id]))
        : undefined;

    applyIssueFields(issue, payload.patch, nextOrder, payload.now);
  },
};

export const moveIssueCommand: Command<MoveIssuePayload> = {
  type: "issue/move",
  label: (payload, state) =>
    `Move ${(state !== undefined ? getOwnIssue(state.issues, payload.id)?.key : undefined) ?? payload.id} to ${STATUS_LABELS[payload.status]}`,
  run: (draft, payload) => {
    const issue = getOwnIssue(draft.issues, payload.id);
    if (
      issue === undefined ||
      !isValidOrderKey(payload.order) ||
      !isValidEpochMs(payload.now) ||
      payload.now < issue.createdAt
    ) {
      return;
    }
    if (issue.status === payload.status && issue.order === payload.order) {
      return;
    }
    issue.status = payload.status;
    issue.order = payload.order;
    issue.updatedAt = payload.now;
  },
};

export const bulkUpdateIssuesCommand: Command<BulkUpdateIssuesPayload> = {
  type: "issue/bulkUpdate",
  label: (payload) => `Update ${pluralizeIssues(payload.ids.length)}`,
  run: (draft, payload) => {
    if (payload.ids.length === 0 || !isValidEpochMs(payload.now)) {
      return;
    }
    if (payload.patch.title !== undefined && !isValidLiveTitle(payload.patch.title)) {
      return;
    }
    if (!hasValidReferences(draft, payload.patch)) {
      return;
    }

    const uniqueTargets: Issue[] = [];
    const seen = new Set<IssueId>();
    for (const id of payload.ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const found = getOwnIssue(draft.issues, id);
      if (found !== undefined && payload.now >= found.createdAt) {
        uniqueTargets.push(found);
      }
    }
    if (uniqueTargets.length === 0) {
      return;
    }

    let statusOrders: string[] = [];
    let statusOrderIndex = 0;
    if (payload.patch.status !== undefined) {
      const targetStatus = payload.patch.status;
      const movingIssues = uniqueTargets.filter((iss) => iss.status !== targetStatus);
      if (movingIssues.length > 0) {
        const movingSet = new Set(movingIssues.map((iss) => iss.id));
        const firstTailKey = nextOrderForStatus(draft.issues, targetStatus, movingSet);
        const restResult = betweenOrderKeysN(
          firstTailKey,
          null,
          movingIssues.length - 1,
        );
        if (!restResult.ok) {
          return;
        }
        statusOrders = [firstTailKey, ...restResult.value];
      }
    }

    for (const issue of uniqueTargets) {
      const needsNewOrder =
        payload.patch.status !== undefined && payload.patch.status !== issue.status;
      const assignedOrder = needsNewOrder ? statusOrders[statusOrderIndex] : undefined;
      if (needsNewOrder) {
        statusOrderIndex += 1;
      }
      applyIssueFields(issue, payload.patch, assignedOrder, payload.now);
    }
  },
};

export const bulkMoveIssuesCommand: Command<BulkMoveIssuesPayload> = {
  type: "issue/bulkMove",
  label: (payload) =>
    `Move ${pluralizeIssues(payload.ids.length)} to ${STATUS_LABELS[payload.status]}`,
  run: (draft, payload) => {
    if (payload.ids.length === 0 || !isValidEpochMs(payload.now)) {
      return;
    }

    const targets: Issue[] = [];
    const targetSet = new Set<IssueId>();
    for (const id of payload.ids) {
      if (targetSet.has(id)) continue;
      const issue = getOwnIssue(draft.issues, id);
      if (issue !== undefined && payload.now >= issue.createdAt) {
        targetSet.add(id);
        targets.push(issue);
      }
    }
    if (targets.length === 0) {
      return;
    }

    let generatedOrders: string[];
    if (payload.afterOrder === undefined && payload.beforeOrder === undefined) {
      const firstTail = nextOrderForStatus(draft.issues, payload.status, targetSet);
      const rest = betweenOrderKeysN(firstTail, null, targets.length - 1);
      if (!rest.ok) {
        return;
      }
      generatedOrders = [firstTail, ...rest.value];
    } else {
      const batchResult = betweenOrderKeysN(
        payload.afterOrder ?? null,
        payload.beforeOrder ?? null,
        targets.length,
      );
      if (!batchResult.ok) {
        return;
      }
      generatedOrders = batchResult.value;
    }

    for (let i = 0; i < targets.length; i += 1) {
      const issue = targets[i];
      const nextOrder = generatedOrders[i];
      if (issue === undefined || nextOrder === undefined) continue;
      if (issue.status !== payload.status || issue.order !== nextOrder) {
        issue.status = payload.status;
        issue.order = nextOrder;
        issue.updatedAt = payload.now;
      }
    }
  },
};

export const deleteIssueCommand: Command<DeleteIssuePayload> = {
  type: "issue/delete",
  label: (payload, state) =>
    `Delete ${(state !== undefined ? getOwnIssue(state.issues, payload.id)?.key : undefined) ?? payload.id}`,
  run: (draft, payload) => {
    if (!Object.hasOwn(draft.issues, payload.id)) {
      return;
    }
    Reflect.deleteProperty(draft.issues, payload.id);
  },
};

export const bulkDeleteIssuesCommand: Command<BulkDeleteIssuesPayload> = {
  type: "issue/bulkDelete",
  label: (payload) => `Delete ${pluralizeIssues(payload.ids.length)}`,
  run: (draft, payload) => {
    for (const id of payload.ids) {
      if (Object.hasOwn(draft.issues, id)) {
        Reflect.deleteProperty(draft.issues, id);
      }
    }
  },
};

export const createLabelCommand: Command<CreateLabelPayload> = {
  type: "label/create",
  label: (payload) => `Create label ${payload.name.trim()}`,
  run: (draft, payload) => {
    const trimmedName = payload.name.trim();
    if (
      !isValidEntityIdToken(payload.id) ||
      Object.hasOwn(draft.labels, payload.id) ||
      trimmedName.length === 0 ||
      trimmedName.length > LABEL_NAME_MAX_LENGTH ||
      !isValidLabelColorToken(payload.color)
    ) {
      return;
    }

    const lowerName = trimmedName.toLowerCase();
    for (const existing of Object.values(draft.labels)) {
      if (existing.name.toLowerCase() === lowerName) {
        return;
      }
    }

    draft.labels[payload.id] = {
      id: payload.id,
      name: trimmedName,
      color: payload.color,
    };
  },
};

export const replaceAllDataCommand: Command<ReplaceAllDataPayload> = {
  type: "data/replaceAll",
  resetsHistory: true,
  label: (payload) => payload.reason ?? "Replace workspace data",
  run: (draft, payload) => {
    const validated = parseDataState(payload.data);
    if (!validated.ok) {
      return;
    }
    const next = structuredClone(validated.value);
    draft.issues = next.issues;
    draft.labels = next.labels;
    draft.members = next.members;
    draft.sprints = next.sprints;
    draft.nextIssueNumber = next.nextIssueNumber;
  },
};
