"use client";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { issueApi } from "@/lib/api";
import { plural } from "@/lib/format";
import { byBoardOrder, columnLabel, issueKey, statusInColumn } from "@/lib/issues";
import type { ColumnResponse, IssueResponse, IssueStatus, UpdateIssueRequest } from "@/lib/types";

/** Null clears a field. The API needs a separate flag for that. */
export type IssueChange = Partial<
  Pick<IssueResponse, "title" | "description" | "priority" | "assigneeId" | "storyPoints" | "dueDate" | "sprintId" | "labels">
>;

function toRequest(change: IssueChange): UpdateIssueRequest {
  const { labels, assigneeId, storyPoints, dueDate, sprintId, description, ...rest } = change;
  return {
    ...rest,
    ...(description !== undefined && { description: description ?? "" }),
    ...(labels && { labelIds: labels.map((l) => l.id) }),
    ...(assigneeId !== undefined && (assigneeId === null ? { clearAssignee: true } : { assigneeId })),
    ...(storyPoints !== undefined && (storyPoints === null ? { clearStoryPoints: true } : { storyPoints })),
    ...(dueDate !== undefined && (dueDate === null ? { clearDueDate: true } : { dueDate })),
    ...(sprintId !== undefined && (sprintId === null ? { clearSprint: true } : { sprintId })),
  };
}

interface Placement {
  issue: IssueResponse;
  columnId: number;
  status: IssueStatus;
  /** The issue directly below. Empty means the end of the column. */
  belowId?: number;
}

/** Applies a move the same way as the server, which renumbers the target column. */
function place(issues: IssueResponse[], { issue, columnId, status, belowId }: Placement) {
  const column = issues.filter((i) => i.columnId === columnId && i.id !== issue.id).sort(byBoardOrder);
  const below = column.findIndex((i) => i.id === belowId);
  column.splice(below < 0 ? column.length : below, 0, issue);
  const rank = new Map(column.map((i, index) => [i.id, index + 1]));
  return issues.map((i) => ({
    ...i,
    ...(i.id === issue.id && { columnId, status }),
    ...(rank.has(i.id) && { orderIndex: rank.get(i.id)! }),
  }));
}

// All issue editors in a workspace share the same board data. Keep writes in
// click order even if a previous request is slow or its editor has unmounted.
const pendingWrites = new Map<number, Promise<void>>();

export const hasPendingWrites = (orgId: number) => pendingWrites.has(orgId);

/** Edits and moves for one or many issues: instant on screen, saved in order, with undo. */
export function useIssueActions(orgId: number) {
  const client = useQueryClient();

  async function run<T extends { issue: IssueResponse }>(
    tasks: T[],
    preview: (issues: IssueResponse[], task: T) => IssueResponse[],
    save: (task: T) => Promise<unknown>
  ): Promise<T[]> {
    const projectIds = [...new Set(tasks.map((t) => t.issue.projectId))];
    const key = (projectId: number) => ["issues", orgId, projectId];
    const saved: T[] = [];
    let problem = "";
    const previous = pendingWrites.get(orgId);
    let finish!: () => void;
    const current = new Promise<void>((resolve) => { finish = resolve; });
    pendingWrites.set(orgId, current);
    try {
      await Promise.all(projectIds.map((id) => client.cancelQueries({ queryKey: key(id) })));
      for (const id of projectIds) {
        client.setQueryData<IssueResponse[]>(key(id), (old) =>
          old && tasks.filter((t) => t.issue.projectId === id).reduce(preview, old)
        );
      }
      // Show the new value immediately, but wait to send it.
      await previous;
      for (const task of tasks) {
        try {
          await save(task);
          saved.push(task);
        } catch (error) {
          problem = error instanceof Error ? error.message : "Request failed";
        }
      }
    } finally {
      finish();
      // Refetch only after the last queued edit so earlier responses cannot overwrite the preview.
      if (pendingWrites.get(orgId) === current) {
        pendingWrites.delete(orgId);
        for (const name of ["issues", "activity", "sprints"]) client.invalidateQueries({ queryKey: [name, orgId] });
      }
    }
    if (problem) {
      toast.error(tasks.length > 1 ? `${plural(tasks.length - saved.length, "issue")} not changed. ${problem}` : problem);
    }
    return saved;
  }

  const saveChanges = (tasks: { issue: IssueResponse; change: IssueChange }[]) =>
    run(
      tasks,
      (issues, { issue, change }) => issues.map((i) => (i.id === issue.id ? { ...i, ...change } : i)),
      ({ issue, change }) => issueApi.update(orgId, issue.projectId, issue.id, toRequest(change))
    );

  const savePlacements = (tasks: Placement[]) =>
    run(tasks, place, ({ issue, columnId, status, belowId }) =>
      issueApi.move(orgId, issue.projectId, issue.id, { columnId, status, afterIssueId: belowId })
    );

  async function edit(issues: IssueResponse[], change: IssueChange, message?: string) {
    const saved = await saveChanges(issues.map((issue) => ({ issue, change })));
    if (!message || !saved.length) return;
    const undo = saved.map(({ issue }) => ({
      issue,
      change: Object.fromEntries(Object.keys(change).map((key) => [key, issue[key as keyof IssueChange]])) as IssueChange,
    }));
    toast(saved.length > 1 ? `${message} on ${saved.length} issues` : message, {
      action: { label: "Undo", onClick: () => void saveChanges(undo) },
    });
  }

  /** Without belowId, issues that are already in the column stay where they are. */
  async function move(issues: IssueResponse[], column: ColumnResponse, belowId?: number | null) {
    const moving = belowId === undefined ? issues.filter((i) => i.columnId !== column.id) : issues;
    if (!moving.length) return;
    const before = client.getQueryData<IssueResponse[]>(["issues", orgId, moving[0].projectId]) ?? [];
    const nextInColumn = (issue: IssueResponse) =>
      before.filter((i) => i.columnId === issue.columnId).sort(byBoardOrder).find((i) => byBoardOrder(i, issue) > 0)?.id;
    if (belowId !== undefined && moving[0].columnId === column.id && (nextInColumn(moving[0]) ?? null) === belowId) return;

    const saved = await savePlacements(
      moving.map((issue) => ({
        issue,
        columnId: column.id,
        status: column.mappedStatus ?? statusInColumn(column.name, issue.status),
        belowId: belowId ?? undefined,
      }))
    );
    const changedColumn = saved.filter(({ issue }) => issue.columnId !== column.id);
    if (!changedColumn.length) return;
    // Put the lowest issue back first, so each neighbor is already in place.
    const undo = changedColumn
      .map(({ issue }) => issue)
      .sort((a, b) => byBoardOrder(b, a))
      .map((issue) => ({ issue, columnId: issue.columnId, status: issue.status, belowId: nextInColumn(issue) }));
    const what = undo.length > 1 ? plural(undo.length, "issue") : issueKey(undo[0].issue.id);
    toast(`${what} moved to ${columnLabel(column.name)}`, {
      action: { label: "Undo", onClick: () => void savePlacements(undo) },
    });
  }

  return { edit, move };
}
