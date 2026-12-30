"use client";

import type { DragEvent } from "react";
import { Ellipsis } from "lucide-react";
import { issueKey, priorityLabel } from "@/lib/issues";
import type { IssueResponse } from "@/lib/types";
import { onRowClick } from "@/components/issues/issue-row";
import { useIssueMenus } from "@/components/issues/pickers";
import { useShell } from "@/components/shell/app-shell";
import { Avatar, DueDate, LabelChips, Points, PriorityIcon } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

interface IssueCardProps {
  issue: IssueResponse;
  dragging: boolean;
  onDragStart: (event: DragEvent) => void;
  onDragEnd: () => void;
}

export function IssueCard({ issue, dragging, onDragStart, onDragEnd }: IssueCardProps) {
  const { memberName } = useWorkspace();
  const { openIssue, openIssueId } = useShell();
  const menus = useIssueMenus();
  const open = () => openIssue(issue.id);
  return (
    <article
      className={`card ${dragging ? "is-dragging" : ""}`}
      data-issue={issue.id}
      data-current={openIssueId === issue.id}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onRowClick(open)}
    >
      <button className="card-title" onClick={open}>
        {issue.kind && issue.kind !== "Task" && <span className="text-muted">{issue.kind} · </span>}{issue.title}
      </button>
      {issue.labels.length > 0 && (
        <div className="card-labels">
          <LabelChips labels={issue.labels} />
        </div>
      )}
      <div className="card-meta">
        <span className="key">{issueKey(issue.id)}</span>
        <button className="glyph-btn -mx-1" aria-label={`Priority, ${priorityLabel(issue.priority)}`} onClick={(e) => menus.priority(e, [issue])}>
          <PriorityIcon priority={issue.priority} />
        </button>
        {!!issue.storyPoints && <Points value={issue.storyPoints} />}
        <DueDate issue={issue} />
        <span className="flex-1" />
        <button className="glyph-btn" title="Move to a column" aria-label="Move to a column" onClick={(e) => menus.column(e, [issue])}>
          <Ellipsis size={16} />
        </button>
        {!!issue.collaboratorIds.length && <small className="text-muted" title={issue.collaboratorIds.map(memberName).join(", ")}>+{issue.collaboratorIds.length}</small>}
        <button className="glyph-btn -ml-1.5" aria-label={`Assignee, ${memberName(issue.assigneeId) ?? "nobody"}`} onClick={(e) => menus.assignee(e, [issue])}>
          <Avatar id={issue.assigneeId} name={memberName(issue.assigneeId)} size={24} />
        </button>
      </div>
    </article>
  );
}
