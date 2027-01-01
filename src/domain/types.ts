import type { IssueId, LabelId, MemberId, SprintId } from "./ids.ts";

export const STATUSES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Readonly<Record<Status, string>> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
};

export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Readonly<Record<Priority, string>> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const LABEL_COLOR_TOKENS = [
  "blue",
  "violet",
  "teal",
  "green",
  "amber",
  "orange",
  "red",
  "pink",
  "slate",
] as const;
export type LabelColorToken = (typeof LABEL_COLOR_TOKENS)[number];

export const CURRENT_USER_ALIAS = "me" as const;
export const CURRENT_SPRINT_ALIAS = "current" as const;
export const UNASSIGNED_ALIAS = "none" as const;

export const ISSUE_TITLE_MAX_LENGTH = 200;
export const LABEL_NAME_MAX_LENGTH = 40;
export const MEMBER_NAME_MAX_LENGTH = 80;
export const SPRINT_NAME_MAX_LENGTH = 80;

export interface Issue {
  id: IssueId;
  key: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  labelIds: LabelId[];
  assigneeId: MemberId | null;
  sprintId: SprintId | null;
  order: string;
  createdAt: number;
  updatedAt: number;
}

export interface Label {
  id: LabelId;
  name: string;
  color: string;
}

export interface Member {
  id: MemberId;
  name: string;
  avatarUrl: string | null;
}

export interface Sprint {
  id: SprintId;
  name: string;
  startDate: number;
  endDate: number;
}

export interface DataState {
  issues: Record<IssueId, Issue>;
  labels: Record<LabelId, Label>;
  members: Record<MemberId, Member>;
  sprints: Record<SprintId, Sprint>;
  nextIssueNumber: number;
}

export interface Command<P> {
  readonly type: string;
  readonly label: (payload: P, state?: Readonly<DataState>) => string;
  readonly run: (draft: DataState, payload: P) => void;
  readonly coalesceKey?: ((payload: P) => string | undefined) | undefined;
  readonly resetsHistory?: boolean | undefined;
}

export function createEmptyDataState(): DataState {
  return {
    issues: {},
    labels: {},
    members: {},
    sprints: {},
    nextIssueNumber: 1,
  };
}

export function findCurrentSprint(
  sprints: Readonly<Record<SprintId, Sprint>>,
  nowMs: number,
): Sprint | null {
  let chosen: Sprint | null = null;
  for (const sprint of Object.values(sprints)) {
    if (sprint.startDate <= nowMs && nowMs <= sprint.endDate) {
      if (
        chosen === null ||
        sprint.startDate < chosen.startDate ||
        (sprint.startDate === chosen.startDate && sprint.id < chosen.id)
      ) {
        chosen = sprint;
      }
    }
  }
  return chosen;
}
