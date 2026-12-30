"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { Calendar, ChevronDown, RefreshCw, Tag } from "lucide-react";
import { toast } from "sonner";
import { useColumns, useCreateIssue } from "@/hooks/use-queries";
import { dueText, plural } from "@/lib/format";
import { columnLabel, issueKey, priorityLabel, statusInColumn } from "@/lib/issues";
import type { ColumnResponse, LabelResponse, Priority, SprintResponse } from "@/lib/types";
import { AssigneeMenu, ColumnMenu, DueMenu, EstimateMenu, LabelMenu, PriorityMenu, SprintMenu } from "@/components/issues/pickers";
import { MenuItem, useMenu } from "@/components/ui/menu";
import { Modal } from "@/components/ui/modal";
import { Avatar, LabelChips, PriorityIcon, ProjectCode, StatusIcon } from "@/components/ui/pieces";
import { usePlanning } from "./planning";
import { useWorkspace } from "@/components/workspace";

interface Draft {
  title: string;
  description: string;
  kind: string;
  priority: Priority;
  storyPoints: number | null;
  dueDate: string | null;
  column: ColumnResponse | null;
  assigneeId: number | null;
  sprint: SprintResponse | null;
  labels: LabelResponse[];
}

/** These belong to one project, so they reset when the project changes. */
const projectFields = { column: null, assigneeId: null, sprint: null, labels: [] };

export function NewIssueDialog({ projectId: initialProject, onClose }: { projectId: number; onClose: () => void }) {
  const { orgId, projects, memberName } = useWorkspace();
  const [projectId, setProjectId] = useState(initialProject);
  const [draft, setDraft] = useState<Draft>({
    title: "", description: "", kind: "Task", priority: "MEDIUM", storyPoints: null, dueDate: null, ...projectFields,
  });
  const [another, setAnother] = useState(false);
  const { data: columns = [] } = useColumns(orgId, projectId);
  const { items } = usePlanning(projectId);
  const templates = items.filter((i) => i.category === "template");
  const create = useCreateIssue();
  const openMenu = useMenu();
  const set = (change: Partial<Draft>) => setDraft((old) => ({ ...old, ...change }));
  const column = draft.column ?? columns[0];
  const project = projects.find((p) => p.id === projectId)!;

  const submit = async () => {
    const title = draft.title.trim();
    if (create.isPending) return;
    if (!column) return void toast.error("Add a column to this board first");
    if (title.length < 2) return void toast.error("A title needs at least 2 characters");
    const issue = await create
      .mutateAsync({
        orgId,
        projectId,
        data: {
          title,
          description: draft.description.trim() || undefined,
          priority: draft.priority,
          kind: draft.kind,
          columnId: column.id,
          status: column.mappedStatus ?? statusInColumn(column.name),
          assigneeId: draft.assigneeId ?? undefined,
          storyPoints: draft.storyPoints ?? undefined,
          dueDate: draft.dueDate ?? undefined,
          sprintId: draft.sprint?.id,
          labelIds: draft.labels.map((l) => l.id),
        },
      })
      .catch(() => null);
    if (!issue) return;
    toast(`${issueKey(issue.id)} created`);
    if (!another) return onClose();
    set({ title: "", description: "" });
    document.getElementById("new-issue-title")?.focus();
  };

  const picker = (label: string, menu: ReactNode, value: ReactNode) => (
    <button type="button" className="btn btn-sm" aria-label={label} onClick={(e: MouseEvent<HTMLElement>) => openMenu(e.currentTarget, menu)}>
      {value}
    </button>
  );

  return (
    <Modal
      title="New issue"
      wide
      onClose={onClose}
      onSubmit={submit}
      lead={
        <button
          type="button"
          className="btn btn-sm"
          aria-label={`Project, ${project.name}`}
          onClick={(e) =>
            openMenu(
              e.currentTarget,
              projects.map((p) => (
                <MenuItem
                  key={p.id}
                  icon={<ProjectCode project={p} />}
                  checked={p.id === projectId}
                  onSelect={() => {
                    if (p.id === projectId) return;
                    setProjectId(p.id);
                    set(projectFields);
                  }}
                >
                  {p.name}
                </MenuItem>
              ))
            )
          }
        >
          <ProjectCode project={project} />
          <span className="truncate">{project.name}</span>
          <ChevronDown size={16} />
        </button>
      }
      footer={
        <>
          <label className="row text-muted mr-auto">
            <input type="checkbox" checked={another} onChange={(e) => setAnother(e.target.checked)} />
            Create another
          </label>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={create.isPending}>Create issue</button>
        </>
      }
    >
      {!!templates.length && <select aria-label="Issue template" className="input" value="" onChange={(e) => {
        const item = templates.find((t) => t.id === Number(e.target.value));
        if (item) {
          const { title, description, kind, priority } = JSON.parse(item.detail);
          set({ title, description, kind, priority });
        }
      }}>
        <option value="">Apply an issue template…</option>
        {templates.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </select>}
      <input
        id="new-issue-title"
        autoFocus
        className="issue-heading"
        aria-label="Issue title"
        placeholder="Issue title"
        autoComplete="off"
        required
        maxLength={200}
        value={draft.title}
        onChange={(e) => set({ title: e.target.value })}
      />
      <textarea
        className="issue-text"
        aria-label="Description"
        placeholder="Add a description"
        value={draft.description}
        onChange={(e) => set({ description: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
        }}
      />
      <div className="flex flex-wrap gap-1.5">
        {picker("Status", <ColumnMenu projectId={projectId} value={column?.id} onSelect={(value) => set({ column: value })} />,
          <><StatusIcon column={column?.name} status="TO_DO" />{column ? columnLabel(column.name) : "Status"}</>)}
        <select aria-label="Issue type" className="btn" value={draft.kind} onChange={(e) => set({ kind: e.target.value })}>
          {["Task", "Bug", "Story", "Epic", "Improvement"].map((t) => <option key={t}>{t}</option>)}
        </select>
        {picker("Priority", <PriorityMenu value={draft.priority} onSelect={(priority) => set({ priority })} />,
          <><PriorityIcon priority={draft.priority} />{priorityLabel(draft.priority)}</>)}
        {picker("Assignee", <AssigneeMenu projectId={projectId} value={draft.assigneeId} onSelect={(id = null) => set({ assigneeId: id })} />,
          <><Avatar id={draft.assigneeId} name={memberName(draft.assigneeId)} size={18} />{memberName(draft.assigneeId) ?? "Assignee"}</>)}
        {picker("Due date", <DueMenu value={draft.dueDate} onSelect={(day = null) => set({ dueDate: day })} />,
          <><Calendar size={16} />{draft.dueDate ? dueText(draft.dueDate) : "Due date"}</>)}
        {picker("Sprint", <SprintMenu projectId={projectId} value={draft.sprint?.id ?? null} onSelect={(sprint) => set({ sprint })} />,
          <><RefreshCw size={16} />{draft.sprint?.name ?? "Sprint"}</>)}
        {picker("Estimate", <EstimateMenu value={draft.storyPoints} onSelect={(points = null) => set({ storyPoints: points })} />,
          draft.storyPoints ? plural(draft.storyPoints, "point") : "Estimate")}
        {picker("Labels", <LabelMenu projectId={projectId} value={draft.labels} onChange={(labels) => set({ labels })} />,
          draft.labels.length ? <LabelChips labels={draft.labels} /> : <><Tag size={16} />Labels</>)}
      </div>
    </Modal>
  );
}
