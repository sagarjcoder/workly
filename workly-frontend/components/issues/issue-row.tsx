"use client";

import type { DragEvent, MouseEvent } from "react";
import { Ellipsis } from "lucide-react";
import { columnLabel, issueKey, priorityLabel, STATUSES } from "@/lib/issues";
import type { IssueResponse } from "@/lib/types";
import { useShell } from "@/components/shell/app-shell";
import { useIssueMenus } from "@/components/issues/pickers";
import { Avatar, DueDate, LabelChips, Points, PriorityIcon, ProjectCode, StatusIcon } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

/** A click anywhere on a row opens the issue, except on a control inside it. */
export const onRowClick = (open: () => void) => (event: MouseEvent) => {
  if (!(event.target as Element).closest("button, a, input, label")) open();
};

interface IssueRowProps {
  issue: IssueResponse;
  column?: string;
  showProject?: boolean;
  hideAssignee?: boolean;
  /** Turns on dragging and the sprint menu. */
  drag?: { onStart: (event: DragEvent) => void; onEnd: () => void; active: boolean };
}

export function IssueRow({ issue, column, showProject, hideAssignee, drag }: IssueRowProps) {
  const { projects, memberName } = useWorkspace();
  const { openIssue, openIssueId } = useShell();
  const menus = useIssueMenus();
  const project = projects.find((p) => p.id === issue.projectId);
  const open = () => openIssue(issue.id);
  const status = column ? columnLabel(column) : STATUSES.find((s) => s.id === issue.status)!.label;

  return (
    <div
      className={`issue-row ${drag?.active ? "is-dragging" : ""}`}
      data-issue={issue.id}
      data-current={openIssueId === issue.id}
      onClick={onRowClick(open)}
      draggable={!!drag}
      onDragStart={drag?.onStart}
      onDragEnd={drag?.onEnd}
    >
      <button className="glyph-btn" title={`Status: ${status}`} aria-label={`Change status, ${status}`} onClick={(e) => menus.column(e, [issue])}>
        <StatusIcon column={column} status={issue.status} />
      </button>
      <span className="key">{issueKey(issue.id)}</span>
      <button className="issue-title flex-1" onClick={open}>
        {issue.title}
      </button>
      <span className="row col-labels">
        <LabelChips labels={issue.labels.slice(0, 2)} />
      </span>
      {showProject && project && (
        <span className="col-project">
          <ProjectCode project={project} />
          <span className="sr-only">{project.name}</span>
        </span>
      )}
      <button
        className="glyph-btn col-priority"
        aria-label={`Priority, ${priorityLabel(issue.priority)}`}
        onClick={(e) => menus.priority(e, [issue])}
      >
        <PriorityIcon priority={issue.priority} />
      </button>
      <DueDate issue={issue} />
      <span className="col-points w-[26px] text-right">{!!issue.storyPoints && <Points value={issue.storyPoints} />}</span>
      {!hideAssignee && (
        <button
          className="glyph-btn col-assignee"
          aria-label={`Assignee, ${memberName(issue.assigneeId) ?? "nobody"}`}
          onClick={(e) => menus.assignee(e, [issue])}
        >
          <Avatar id={issue.assigneeId} name={memberName(issue.assigneeId)} />
        </button>
      )}
      {drag && (
        <button className="glyph-btn" title="Move to a sprint" aria-label="Move to a sprint" onClick={(e) => menus.sprint(e, [issue])}>
          <Ellipsis size={16} />
        </button>
      )}
    </div>
  );
}
