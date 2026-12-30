"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { IssueTools } from "./issue-tools";
import { apiRequest } from "@/lib/api";
import { useProjectMembers } from "@/hooks/use-queries";
import { Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  useAddComment, useAddSubtask, useColumns, useComments, useDeleteComment, useDeleteSubtask, useSprints, useSubtasks, useUpdateSubtask,
} from "@/hooks/use-queries";
import { useIssueActions } from "@/hooks/use-issue-actions";
import { formatTimestamp, plural, timeAgo } from "@/lib/format";
import { columnLabel, priorityLabel } from "@/lib/issues";
import type { IssueResponse } from "@/lib/types";
import { useIssueMenus } from "@/components/issues/pickers";
import { useConfirm } from "@/components/ui/modal";
import { Avatar, DueDate, LabelChips, PriorityIcon, StatusIcon } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

/** Unsent comments, so that closing the panel or opening another issue does not lose them. */
const commentDrafts = new Map<string, string>();

/** Saves when the field loses focus, and also when the panel closes first. */
function SavedText({ value, onSave, ...props }: { value: string; onSave: (value: string) => void } & Record<"className" | "placeholder" | "label", string> & { singleLine?: boolean; maxLength?: number }) {
  const { label, singleLine, ...rest } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef({ draft, value, onSave });
  useEffect(() => {
    latest.current = { draft, value, onSave };
  });
  const save = () => {
    const { draft: text, value: old, onSave: send } = latest.current;
    latest.current.draft = null;
    setDraft(null);
    if (text !== null && text.trim() !== old.trim()) send(text.trim());
  };
  useEffect(
    () => () => {
      const { draft: text, value: old, onSave: send } = latest.current;
      if (text !== null && text.trim() !== old.trim()) send(text.trim());
    },
    []
  );
  return (
    <textarea
      {...rest}
      rows={1}
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => setDraft(singleLine ? e.target.value.replace(/\n/g, " ") : e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (singleLine && e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function IssueTitle({ issue }: { issue: IssueResponse }) {
  const { edit } = useIssueActions(useWorkspace().orgId);
  return (
    <SavedText
      key={issue.id}
      className="issue-heading"
      label="Title"
      placeholder="Issue title"
      singleLine
      maxLength={200}
      value={issue.title}
      onSave={(title) => {
        if (title.length < 2) toast.error("A title needs at least 2 characters");
        else void edit([issue], { title });
      }}
    />
  );
}

export function IssueProperties({ issue }: { issue: IssueResponse }) {
  const { orgId, memberName } = useWorkspace();
  const { data: columns } = useColumns(orgId, issue.projectId);
  const { data: sprints } = useSprints(orgId, issue.projectId);
  const menus = useIssueMenus();
  const column = columns?.find((c) => c.id === issue.columnId);
  const sprint = sprints?.find((s) => s.id === issue.sprintId);
  const none = <span className="text-faint">None</span>;

  const property = (label: string, open: (event: MouseEvent<HTMLElement>, issues: IssueResponse[]) => void, value: ReactNode, wide = false) => (
    <div className={`prop ${wide ? "prop-wide" : ""}`}>
      <span id={`prop-${label}`}>{label}</span>
      <button className="cell-btn" aria-describedby={`prop-${label}`} onClick={(e) => open(e, [issue])}>
        {value}
      </button>
    </div>
  );

  return (
    <div className="props">
      {property("Status", menus.column, <><StatusIcon column={column?.name} status={issue.status} /><span>{column && columnLabel(column.name)}</span></>)}
      {property("Assignee", menus.assignee, <><Avatar id={issue.assigneeId} name={memberName(issue.assigneeId)} /><span className={issue.assigneeId ? "" : "text-muted"}>{memberName(issue.assigneeId) ?? "Unassigned"}</span></>)}
      {property("Priority", menus.priority, <><PriorityIcon priority={issue.priority} /><span>{priorityLabel(issue.priority)}</span></>)}
      {property("Due date", menus.due, issue.dueDate ? <DueDate issue={issue} /> : none)}
      {property("Sprint", menus.sprint, sprint ? <span>{sprint.name}</span> : none)}
      {property("Estimate", menus.estimate, issue.storyPoints ? <span>{plural(issue.storyPoints, "point")}</span> : none)}
      {property("Labels", menus.labels, issue.labels.length ? <LabelChips labels={issue.labels} /> : none, true)}
    </div>
  );
}

// Render a small Markdown subset as text nodes. No user HTML is parsed.
function Formatted({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap break-words">{text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).map((s, i) => {
    if (i % 2 === 0) return s;
    if (s.startsWith("**")) return <strong key={i}>{s.slice(2, -2)}</strong>;
    if (s.startsWith("`")) return <code className="bg-surface rounded px-1" key={i}>{s.slice(1, -1)}</code>;
    return <em key={i}>{s.slice(1, -1)}</em>;
  })}</p>;
}

export function IssueBody({ issue }: { issue: IssueResponse }) {
  const { orgId } = useWorkspace();
  const { edit } = useIssueActions(orgId);
  return (
    <div key={issue.id}>
      <SavedText
        className="issue-text"
        label="Description"
        placeholder="Add a description"
        value={issue.description ?? ""}
        onSave={(description) => void edit([issue], { description })}
      />
      {issue.description && /[*`]/.test(issue.description) && (
        <details><summary className="text-muted cursor-pointer">Preview description</summary><Formatted text={issue.description} /></details>
      )}
      <IssueTools issue={issue} />
      <Subtasks issue={issue} />
      <Comments issue={issue} />
    </div>
  );
}

function Subtasks({ issue }: { issue: IssueResponse }) {
  const ids = { orgId: useWorkspace().orgId, projectId: issue.projectId, issueId: issue.id };
  const { data: subtasks = [] } = useSubtasks(ids);
  const add = useAddSubtask();
  const update = useUpdateSubtask();
  const remove = useDeleteSubtask();
  const [title, setTitle] = useState("");
  const done = subtasks.filter((s) => s.done).length;

  return (
    <section aria-label="Subtasks">
      <h2 className="detail-heading">
        Subtasks {subtasks.length > 0 && <span>{done} of {subtasks.length} done</span>}
      </h2>
      {subtasks.map((s) => {
        const checked = update.isPending && update.variables.subtaskId === s.id ? update.variables.done : s.done;
        return (
          <div key={s.id} className="subtask reveal" data-done={checked}>
            <input type="checkbox" aria-label={s.title} checked={checked} disabled={update.isPending} onChange={(e) => update.mutate({ ...ids, subtaskId: s.id, done: e.target.checked })} />
            <span className="flex-1">{s.title}</span>
            <button className="icon-btn" aria-label={`Delete subtask ${s.title}`} onClick={() => remove.mutate({ ...ids, subtaskId: s.id })}>
              <X size={16} />
            </button>
          </div>
        );
      })}
      <form
        className="mt-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && !add.isPending) add.mutate({ ...ids, title: title.trim() }, { onSuccess: () => setTitle("") });
        }}
      >
        <input className="input" aria-label="Add a subtask" placeholder="Add a subtask" autoComplete="off" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      </form>
    </section>
  );
}

function Comments({ issue }: { issue: IssueResponse }) {
  const { orgId, userId } = useWorkspace();
  const ids = { orgId, projectId: issue.projectId, issueId: issue.id };
  const { data: comments = [] } = useComments(ids);
  const { data: people = [] } = useProjectMembers(orgId, issue.projectId);
  const client = useQueryClient();
  const [editing, setEditing] = useState<{ id: number; body: string }>();
  const update = useMutation({
    mutationFn: (draft: { id: number; body: string }) => apiRequest(
      `/orgs/${orgId}/projects/${issue.projectId}/issues/${issue.id}/comments/${draft.id}`,
      { method: "PUT", body: JSON.stringify({ body: draft.body.trim() }) }
    ),
    onError: (error) => toast.error(error.message),
    onSuccess: () => {
      setEditing(undefined);
      void client.invalidateQueries({ queryKey: ["comments", orgId, issue.projectId, issue.id] });
    },
  });
  const add = useAddComment();
  const remove = useDeleteComment();
  const confirm = useConfirm();
  const draftKey = `${userId}:${issue.id}`;
  const [body, setText] = useState(commentDrafts.get(draftKey) ?? "");
  const setBody = (text: string) => {
    commentDrafts.set(draftKey, text);
    setText(text);
  };
  const send = () => {
    if (body.trim() && !add.isPending) add.mutate({ ...ids, body: body.trim() }, { onSuccess: () => setBody("") });
  };

  return (
    <section aria-label="Comments">
      <h2 className="detail-heading">
        Comments {comments.length > 0 && <span>{comments.length}</span>}
      </h2>
      {comments.map((c) => (
        <div key={c.id} className="comment reveal">
          <Avatar id={c.authorId} name={c.authorName} size={26} />
          <div className="flex-1">
            <div className="row min-h-5">
              <b>{c.authorName}</b>
              <time className="text-faint text-[12.5px]" dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                {timeAgo(c.createdAt)}
              </time>
              <span className="flex-1" />
              {c.authorId === userId && (
                <button
                  className="icon-btn -my-1"
                  aria-label="Delete comment"
                  onClick={() =>
                    confirm({
                      title: "Delete comment?",
                      text: "You cannot undo this.",
                      action: "Delete comment",
                      danger: true,
                      onConfirm: () => remove.mutate({ ...ids, commentId: c.id }),
                    })
                  }
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            {editing?.id === c.id ? <div className="grid gap-1">
              <textarea className="input" aria-label="Edit comment" maxLength={10000} value={editing.body} onChange={(e) => setEditing({ id: c.id, body: e.target.value })} />
              <div className="row">
                <button className="btn" disabled={!editing.body.trim() || update.isPending} onClick={() => update.mutate(editing)}>Save comment</button>
                <button className="btn" onClick={() => setEditing(undefined)}>Cancel</button>
              </div>
            </div> : <>
              <Formatted text={c.body} />
              {c.authorId === userId && <button className="text-muted text-xs" aria-label="Edit comment" onClick={() => setEditing(c)}>Edit</button>}
            </>}
          </div>
        </div>
      ))}
      <form
        className="mt-2 grid justify-items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          className="input"
          rows={2}
          maxLength={10000}
          aria-label="Write a comment"
          placeholder="Write a comment"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="row w-full flex-wrap">
          <small className="text-muted">**Bold** · *Italic* · `Code`</small>
          <select className="btn ml-auto max-w-36" aria-label="Mention a teammate" value="" onChange={(e) => {
            if (e.target.value) setBody((body.trimEnd() ? body.trimEnd() + " " : "") + "@" + e.target.value + " ");
          }}>
            <option value="">@ Mention</option>
            {people.filter((m) => m.userId !== userId).map((m) => <option key={m.userId} value={m.userEmail}>{m.userName}</option>)}
          </select>
          <button className="btn" disabled={!body.trim() || body.length > 10000 || add.isPending}>Comment</button>
        </div>
      </form>
    </section>
  );
}

export function IssueFacts({ issue }: { issue: IssueResponse }) {
  const { memberName } = useWorkspace();
  return (
    <div className="text-muted mt-4 grid gap-1 text-[12.5px]">
      <span>Reported by {memberName(issue.reporterId)}</span>
      <span>
        Created {formatTimestamp(issue.createdAt)}, updated {formatTimestamp(issue.updatedAt)}
      </span>
    </div>
  );
}
