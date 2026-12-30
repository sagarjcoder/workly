"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useCreateSprint, useDeleteSprint, useUpdateSprint } from "@/hooks/use-queries";
import { useIssueActions } from "@/hooks/use-issue-actions";
import { useProject } from "@/hooks/use-project";
import { formatDay, plural } from "@/lib/format";
import { byBoardOrder, isOpen, matchesFilters, priorityRank, sprintTimeLeft, sumPoints } from "@/lib/issues";
import type { IssueResponse, SprintResponse } from "@/lib/types";
import { FilterBar, useIssueFilters } from "@/components/issues/filter-bar";
import { IssueRow } from "@/components/issues/issue-row";
import { MenuItem, useMenu } from "@/components/ui/menu";
import { Modal, ModalActions, useConfirm } from "@/components/ui/modal";
import { PointsMeter } from "@/components/ui/pieces";

const ORDER = { ACTIVE: 0, PLANNED: 1, COMPLETED: 2 };

export default function SprintsPage() {
  const { orgId, projectId, sprints } = useProject();
  const { edit } = useIssueActions(orgId);
  const [form, setForm] = useState<SprintResponse | "new" | null>(null);
  const [dragged, setDragged] = useState<IssueResponse | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const sorted = [...sprints].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.id - b.id);
  const block = (sprint: SprintResponse | null) => {
    const id = sprint?.id ?? 0;
    return (
      <section
        key={id}
        className="sprint"
        aria-label={sprint?.name ?? "Backlog"}
        data-over={!!dragged && over === id}
        onDragOver={(e) => {
          if (!dragged) return;
          e.preventDefault();
          if (over !== id) setOver(id);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
        onDrop={(e) => {
          e.preventDefault();
          if (dragged && (dragged.sprintId ?? 0) !== id) {
            void edit([dragged], { sprintId: sprint?.id ?? null }, `Moved to ${sprint?.name ?? "backlog"}`);
          }
          setDragged(null);
          setOver(null);
        }}
      >
        <SprintBlock
          sprint={sprint}
          dragged={dragged}
          onDrag={(issue) => {
            // Starting a drag must not change the page in the same tick, or Chrome cancels it.
            setTimeout(() => setDragged(issue));
            if (!issue) setOver(null);
          }}
          onEdit={() => setForm(sprint)}
        />
      </section>
    );
  };

  return (
    <>
      <FilterBar projectId={projectId}>
        <button className="btn btn-sm" onClick={() => setForm("new")}>
          <Plus size={16} />
          New sprint
        </button>
      </FilterBar>
      <div className="page-body">
        <div className="wrap">
          {sorted.filter((s) => s.status !== "COMPLETED").map(block)}
          {block(null)}
          {sorted.filter((s) => s.status === "COMPLETED").reverse().map(block)}
        </div>
      </div>
      {form && <SprintForm sprint={form === "new" ? null : form} onClose={() => setForm(null)} />}
    </>
  );
}

interface SprintBlockProps {
  sprint: SprintResponse | null;
  dragged: IssueResponse | null;
  onDrag: (issue: IssueResponse | null) => void;
  onEdit: () => void;
}

function SprintBlock({ sprint, dragged, onDrag, onEdit }: SprintBlockProps) {
  const { orgId, projectId, issues, columns, activeSprint } = useProject();
  const filters = useIssueFilters();
  const update = useUpdateSprint();
  const remove = useDeleteSprint();
  const confirm = useConfirm();
  const openMenu = useMenu();
  const [open, setOpen] = useState(sprint?.status !== "COMPLETED");

  const columnRank = (i: IssueResponse) => columns.findIndex((c) => c.id === i.columnId);
  // Finished work without a sprint is history, not backlog.
  const own = issues.filter((i) => (sprint ? i.sprintId === sprint.id : !i.sprintId && isOpen(i)));
  const shown = own
    .filter((i) => matchesFilters(i, filters))
    .sort((a, b) => columnRank(a) - columnRank(b) || priorityRank(a.priority) - priorityRank(b.priority) || byBoardOrder(a, b));
  const left = sprint && sprintTimeLeft(sprint);

  const setStatus = (status: "ACTIVE" | "COMPLETED", message: string, undo?: "ACTIVE") =>
    sprint &&
    update.mutate(
      { orgId, projectId, sprintId: sprint.id, data: { status } },
      {
        onSuccess: () =>
          toast(message, {
            action: undo && {
              label: "Undo",
              onClick: () => update.mutate({ orgId, projectId, sprintId: sprint.id, data: { status: undo } }),
            },
          }),
      }
    );
  const start = () => {
    if (!sprint) return;
    const run = () => setStatus("ACTIVE", `${sprint.name} started`);
    if (!activeSprint) return run();
    confirm({
      title: `Start ${sprint.name}?`,
      text: `${activeSprint.name} is active. Workly completes it when ${sprint.name} starts. Its unfinished issues stay in ${activeSprint.name}.`,
      action: "Start sprint",
      onConfirm: run,
    });
  };
  const complete = () => {
    if (!sprint) return;
    const unfinished = own.filter(isOpen).length;
    confirm({
      title: `Complete ${sprint.name}?`,
      text: unfinished
        ? `${plural(unfinished, "open issue")} will stay in ${sprint.name}. If the team still needs them, move them to the backlog or another sprint first.`
        : own.length
          ? "All issues are done."
          : "This sprint has no issues.",
      action: "Complete sprint",
      onConfirm: () => setStatus("COMPLETED", `${sprint.name} completed`, "ACTIVE"),
    });
  };
  const askDelete = () =>
    sprint &&
    confirm({
      title: `Delete ${sprint.name}?`,
      text: "Its issues return to the backlog.",
      action: "Delete sprint",
      danger: true,
      onConfirm: () => remove.mutate({ orgId, projectId, sprintId: sprint.id }),
    });

  const dates = sprint && (sprint.startDate || sprint.endDate)
    ? [sprint.startDate, sprint.endDate].map((d) => (d ? formatDay(d) : "open")).join(" to ") + ", "
    : "";

  return (
    <>
      <div className="sprint-head">
        <button className="row font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          {sprint?.name ?? "Backlog"}
        </button>
        <span className="text-muted">
          {dates}
          {plural(own.length, "issue")}, {plural(sumPoints(own), "point")}
        </span>
        {sprint?.status === "ACTIVE" && <span className="tag tag-accent">Active, {left?.text}</span>}
        {sprint?.status === "COMPLETED" && <span className="tag tag-success">Completed</span>}
        <span className="flex-1" />
        {sprint?.status === "ACTIVE" && <button className="btn btn-sm" disabled={update.isPending} onClick={complete}>Complete sprint</button>}
        {sprint?.status === "PLANNED" && <button className="btn btn-sm" disabled={update.isPending} onClick={start}>Start sprint</button>}
        {sprint && (
          <button
            className="icon-btn"
            aria-label={`Options for ${sprint.name}`}
            onClick={(e) =>
              openMenu(
                e.currentTarget,
                <>
                  <MenuItem icon={<Pencil size={16} />} onSelect={onEdit}>Edit sprint</MenuItem>
                  <MenuItem icon={<Trash2 size={16} />} danger onSelect={askDelete}>Delete sprint</MenuItem>
                </>
              )
            }
          >
            <Ellipsis size={16} />
          </button>
        )}
      </div>
      {open && (
        <>
          {sprint && (sprint.goal || sprint.status === "ACTIVE") && (
            <div className="sprint-goal">
              {sprint.goal && <p>{sprint.goal}</p>}
              {sprint.status === "ACTIVE" && (
                <div className="row gap-3">
                  <div className="flex-1">
                    <PointsMeter done={sprint.pointsDone} total={sprint.pointsTotal} />
                  </div>
                  <span className="text-muted">{sprint.pointsDone} of {sprint.pointsTotal} points done</span>
                </div>
              )}
            </div>
          )}
          <div className="rows">
            {shown.map((issue) => (
              <IssueRow
                key={issue.id}
                issue={issue}
                column={columns.find((c) => c.id === issue.columnId)?.name}
                drag={{
                  active: dragged?.id === issue.id,
                  onStart: (e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", issue.title);
                    onDrag(issue);
                  },
                  onEnd: () => onDrag(null),
                }}
              />
            ))}
            {!shown.length && (
              <div className="empty py-4">
                {own.length
                  ? "No issues match these filters."
                  : sprint
                    ? "Drag issues here, or use the menu at the end of a row."
                    : "The backlog is empty."}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

function SprintForm({ sprint, onClose }: { sprint: SprintResponse | null; onClose: () => void }) {
  const { orgId, projectId } = useProject();
  const create = useCreateSprint();
  const update = useUpdateSprint();
  const [form, setForm] = useState({
    name: sprint?.name ?? "",
    goal: sprint?.goal ?? "",
    startDate: sprint?.startDate ?? "",
    endDate: sprint?.endDate ?? "",
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const submit = () => {
    const data = {
      name: form.name.trim(),
      goal: form.goal.trim(),
      startDate: form.startDate || undefined,
      endDate: form.endDate || undefined,
    };
    if (sprint) {
      update.mutate({ orgId, projectId, sprintId: sprint.id, data }, { onSuccess: () => { onClose(); toast("Sprint saved"); } });
    } else {
      create.mutate({ orgId, projectId, data }, { onSuccess: onClose });
    }
  };

  return (
    <Modal
      title={sprint ? "Edit sprint" : "New sprint"}
      onClose={onClose}
      onSubmit={submit}
      footer={<ModalActions submit={sprint ? "Save sprint" : "Create sprint"} busy={create.isPending || update.isPending} onCancel={onClose} />}
    >
      <label className="field">
        <span>Name</span>
        <input className="input" autoFocus required maxLength={120} placeholder="Sprint 1" value={form.name} onChange={set("name")} />
      </label>
      <label className="field">
        <span>Goal</span>
        <textarea className="input" rows={2} placeholder="What is true when this sprint ends?" value={form.goal} onChange={set("goal")} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        {/* The API can change a date but not remove it, so a saved date stays required. */}
        <label className="field">
          <span>Start</span>
          <input className="input" type="date" max={form.endDate || "9999-12-31"} required={!!sprint?.startDate} value={form.startDate} onChange={set("startDate")} />
        </label>
        <label className="field">
          <span>End</span>
          <input className="input" type="date" min={form.startDate || undefined} max="9999-12-31" required={!!sprint?.endDate} value={form.endDate} onChange={set("endDate")} />
        </label>
      </div>
    </Modal>
  );
}
