import { daysUntil } from "@/lib/format";
import type { IssueResponse, IssueStatus, Priority, SprintResponse } from "@/lib/types";

/** Finished work first, because progress bars fill from the left. */
export const STATUSES: { id: IssueStatus; label: string; color: string }[] = [
  { id: "DONE", label: "Done", color: "var(--green)" },
  { id: "IN_REVIEW", label: "In Review", color: "var(--violet)" },
  { id: "IN_PROGRESS", label: "In Progress", color: "var(--amber)" },
  { id: "TO_DO", label: "To Do", color: "var(--border-strong)" },
];

export const PRIORITIES: { id: Priority; label: string }[] = [
  { id: "HIGHEST", label: "Urgent" },
  { id: "HIGH", label: "High" },
  { id: "MEDIUM", label: "Medium" },
  { id: "LOW", label: "Low" },
  { id: "LOWEST", label: "Lowest" },
];

export const priorityLabel = (priority: Priority) => PRIORITIES.find((p) => p.id === priority)!.label;
export const priorityRank = (priority: Priority) => PRIORITIES.findIndex((p) => p.id === priority);

/** The four default columns carry a status. Custom columns do not. */
export function statusForColumn(name?: string): IssueStatus | undefined {
  const normalized = name?.trim().toUpperCase().replaceAll(" ", "_");
  return STATUSES.find((s) => s.id === normalized)?.id;
}

/** The API creates default columns in capitals. Show them like every other name. */
export function columnLabel(name: string) {
  const status = name === name.toUpperCase() && statusForColumn(name);
  return status ? STATUSES.find((s) => s.id === status)!.label : name;
}

/** An issue that leaves Done for a custom column is open again. */
export const statusInColumn = (columnName: string, current?: IssueStatus): IssueStatus =>
  statusForColumn(columnName) ?? (!current || current === "DONE" ? "IN_PROGRESS" : current);

export const isBlockedColumn = (name = "") => /block|on hold|waiting/i.test(name);

export const issueKey = (id: number) => `WRK-${id}`;
export const isOpen = (issue: IssueResponse) => issue.status !== "DONE";
export const isLate = (issue: IssueResponse) => isOpen(issue) && !!issue.dueDate && daysUntil(issue.dueDate) < 0;
export const sumPoints = (issues: IssueResponse[]) => issues.reduce((sum, i) => sum + (i.storyPoints ?? 0), 0);

export const byBoardOrder = (a: IssueResponse, b: IssueResponse) => a.orderIndex - b.orderIndex || a.id - b.id;
export const byDueDate = (a: IssueResponse, b: IssueResponse) =>
  (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9") || priorityRank(a.priority) - priorityRank(b.priority);

/** Open work that someone must act on: late, blocked, or important with no owner. */
export const needsAttention = (issues: IssueResponse[], columnName: (id: number) => string | undefined) =>
  issues
    .filter(
      (i) =>
        isOpen(i) &&
        (isLate(i) || !!i.blockerId || isBlockedColumn(columnName(i.columnId)) || (!i.assigneeId && !i.collaboratorIds.length && priorityRank(i.priority) < 3))
    )
    .sort((a, b) => Number(isLate(b)) - Number(isLate(a)) || priorityRank(a.priority) - priorityRank(b.priority));

export function sprintTimeLeft(sprint: SprintResponse) {
  if (!sprint.endDate) return { text: "No end date", late: false };
  const days = daysUntil(sprint.endDate);
  if (days < 0) return { text: `${-days} ${days === -1 ? "day" : "days"} over`, late: true };
  return { text: days === 0 ? "Ends today" : `${days} ${days === 1 ? "day" : "days"} left`, late: false };
}

/* ---------- Filters. They live in the URL, so a filtered view can be shared. ---------- */

export interface IssueFilters {
  text: string;
  assignee: number[]; // 0 means unassigned
  column: number[];
  status: IssueStatus[];
  priority: Priority[];
  label: number[];
  sprint: number[]; // 0 means no sprint
}

export const FILTER_KEYS = ["q", "assignee", "column", "columnId", "status", "priority", "label", "sprint"] as const;

export function readFilters(params: URLSearchParams | { get(name: string): string | null }): IssueFilters {
  const list = (key: string) => (params.get(key) ?? "").split(",").filter(Boolean);
  const ids = (key: string) => list(key).map(Number).filter(Number.isInteger);
  return {
    text: params.get("q") ?? "",
    assignee: ids("assignee"),
    // Links shared before the redesign stored column and workflow status separately.
    column: ids(params.get("column") === null ? "columnId" : "column"),
    status: list("status").filter((s): s is IssueStatus => STATUSES.some((known) => known.id === s)),
    priority: list("priority").filter((p): p is Priority => PRIORITIES.some((known) => known.id === p)),
    label: ids("label"),
    sprint: ids("sprint"),
  };
}

export const hasFilters = (filters: IssueFilters) => Object.values(filters).some((value) => value.length > 0);

export function matchesFilters(issue: IssueResponse, filters: IssueFilters) {
  const allows = <T>(selected: T[], value: T) => !selected.length || selected.includes(value);
  return (
    `${issue.title} ${issueKey(issue.id)} ${Object.values(issue.customValues).join(" ")}`.toLowerCase().includes(filters.text.trim().toLowerCase()) &&
    (!filters.assignee.length || [issue.assigneeId, ...issue.collaboratorIds].some((id) => id && filters.assignee.includes(id)) ||
      (!issue.assigneeId && !issue.collaboratorIds.length && filters.assignee.includes(0))) &&
    allows(filters.column, issue.columnId) &&
    allows(filters.status, issue.status) &&
    allows(filters.priority, issue.priority) &&
    allows(filters.sprint, issue.sprintId ?? 0) &&
    (!filters.label.length || issue.labels.some((l) => filters.label.includes(l.id)))
  );
}
