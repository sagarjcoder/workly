"use client";

import { Fragment, useState, type DragEvent, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useCreateColumn, useCreateIssue, useDeleteColumn, useRenameColumn, useReorderColumns } from "@/hooks/use-queries";
import { useIssueActions } from "@/hooks/use-issue-actions";
import { useProject } from "@/hooks/use-project";
import { plural } from "@/lib/format";
import { byBoardOrder, columnLabel, matchesFilters, statusInColumn, sumPoints } from "@/lib/issues";
import type { ColumnResponse, IssueResponse } from "@/lib/types";
import { FilterBar, useIssueFilters } from "@/components/issues/filter-bar";
import { IssueCard } from "@/components/issues/issue-card";
import { MenuItem, MenuSeparator, useMenu } from "@/components/ui/menu";
import { useConfirm } from "@/components/ui/modal";
import { StatusIcon } from "@/components/ui/pieces";

interface DropTarget {
  columnId: number;
  /** The card below the drop line. Null means the end of the column. */
  belowId: number | null;
}

export default function BoardPage() {
  const { orgId, projectId, columns, issues } = useProject();
  const filters = { ...useIssueFilters(), column: [] };
  const { move } = useIssueActions(orgId);
  const [dragged, setDragged] = useState<IssueResponse | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const endDrag = () => {
    setDragged(null);
    setTarget(null);
  };

  const onDragOver = (event: DragEvent, columnId: number) => {
    if (!dragged) return;
    event.preventDefault();
    const cards = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-issue]")].filter(
      (card) => Number(card.dataset.issue) !== dragged.id
    );
    const below = cards.find((card) => {
      const box = card.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2;
    });
    const belowId = below ? Number(below.dataset.issue) : null;
    if (target?.columnId !== columnId || target.belowId !== belowId) setTarget({ columnId, belowId });
  };

  return (
    <>
      <FilterBar projectId={projectId} hideStatus />
      <div className="min-h-0 flex-1">
        <div className="board">
          {columns.map((column) => {
            const all = issues.filter((i) => i.columnId === column.id);
            const over = dragged && target?.columnId === column.id ? target : null;
            return (
              <section
                key={column.id}
                className="column"
                aria-label={columnLabel(column.name)}
                data-over={!!over}
                onDragOver={(e) => onDragOver(e, column.id)}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setTarget(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragged && over) void move([dragged], column, over.belowId);
                  endDrag();
                }}
              >
                <Column
                  column={column}
                  shown={all.filter((i) => matchesFilters(i, filters)).sort(byBoardOrder)}
                  total={all.length}
                  dragged={dragged}
                  dropBelow={over?.belowId}
                  onDragStart={(issue, event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", issue.title);
                    // The browser copies the card for the drag image first, then the card can fade.
                    setTimeout(() => setDragged(issue));
                  }}
                  onDragEnd={endDrag}
                />
              </section>
            );
          })}
          <AddColumn />
        </div>
      </div>
    </>
  );
}

interface ColumnProps {
  column: ColumnResponse;
  shown: IssueResponse[];
  /** All issues in the column, including those that the filters hide. */
  total: number;
  dragged: IssueResponse | null;
  dropBelow?: number | null;
  onDragStart: (issue: IssueResponse, event: DragEvent) => void;
  onDragEnd: () => void;
}

function Column({ column, shown, total, dragged, dropBelow, onDragStart, onDragEnd }: ColumnProps) {
  const { orgId, projectId, columns } = useProject();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const rename = useRenameColumn();
  const reorder = useReorderColumns();
  const remove = useDeleteColumn();
  const openMenu = useMenu();
  const confirm = useConfirm();
  const name = columnLabel(column.name);
  const index = columns.findIndex((c) => c.id === column.id);
  const points = sumPoints(shown);

  const shift = (step: 1 | -1) => {
    const order = columns.filter((c) => c.id !== column.id);
    order.splice(index + step, 0, column);
    reorder.mutate({ orgId, projectId, columns: order });
  };
  const askDelete = () =>
    total
      ? confirm({ title: "Move the issues first", text: `“${name}” holds ${plural(total, "issue")}. Move them to another column, then delete this one.` })
      : confirm({
          title: "Delete column?",
          text: `This permanently deletes the column “${name}”.`,
          action: "Delete column",
          danger: true,
          onConfirm: () => remove.mutate({ orgId, projectId, columnId: column.id }),
        });
  const saveName = (value: string) => {
    setRenaming(false);
    if (value.trim() && value.trim() !== name) rename.mutate({ orgId, projectId, columnId: column.id, name: value.trim() });
  };

  return (
    <>
      <div className="column-head">
        <StatusIcon column={column.name} />
        {renaming ? (
          <input
            className="input h-[26px]"
            autoFocus
            aria-label="Column name"
            maxLength={100}
            defaultValue={name}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => saveName(e.target.value)}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                e.preventDefault();
                setRenaming(false);
              }
            }}
          />
        ) : (
          <>
            <h2 className="truncate">{name}</h2>
            <span>{shown.length}</span>
            <span className="flex-1" />
            {points > 0 && <span className="text-xs">{points} pts</span>}
            <button
              className="icon-btn size-6"
              aria-label={`Options for ${name}`}
              onClick={(e) =>
                openMenu(
                  e.currentTarget,
                  <>
                    <MenuItem icon={<Plus size={16} />} onSelect={() => setTimeout(() => setAdding(true))}>Add issue</MenuItem>
                    <MenuItem icon={<Pencil size={16} />} onSelect={() => setTimeout(() => setRenaming(true))}>Rename column</MenuItem>
                    {index > 0 && <MenuItem icon={<ArrowLeft size={16} />} onSelect={() => shift(-1)}>Move left</MenuItem>}
                    {index < columns.length - 1 && <MenuItem icon={<ArrowRight size={16} />} onSelect={() => shift(1)}>Move right</MenuItem>}
                    <MenuSeparator />
                    <MenuItem icon={<Trash2 size={16} />} danger onSelect={askDelete}>Delete column</MenuItem>
                  </>
                )
              }
            >
              <Ellipsis size={16} />
            </button>
          </>
        )}
      </div>
      <div className="cards">
        {shown.map((issue) => (
          <Fragment key={issue.id}>
            {dropBelow === issue.id && <div className="drop-line" />}
            <IssueCard issue={issue} dragging={dragged?.id === issue.id} onDragStart={(e) => onDragStart(issue, e)} onDragEnd={onDragEnd} />
          </Fragment>
        ))}
        {dropBelow === null && <div className="drop-line" />}
        {adding ? (
          <QuickAdd column={column} onClose={() => setAdding(false)} />
        ) : (
          <button className="add-card" onClick={() => setAdding(true)}>
            <Plus size={16} />
            Add issue
          </button>
        )}
      </div>
    </>
  );
}

/** Stays open after each issue, so a list of issues is quick to type. */
function QuickAdd({ column, onClose }: { column: ColumnResponse; onClose: () => void }) {
  const { orgId, projectId } = useProject();
  const create = useCreateIssue();
  const [title, setTitle] = useState("");
  const submit = () => {
    const text = title.trim();
    if (!text || create.isPending) return;
    if (text.length < 2) return void toast.error("A title needs at least 2 characters");
    create.mutate(
      { orgId, projectId, data: { title: text, priority: "MEDIUM", columnId: column.id, status: column.mappedStatus ?? statusInColumn(column.name) } },
      {
        onSuccess: () => {
          setTitle("");
          requestAnimationFrame(() => document.getElementById("quick-add")?.scrollIntoView({ block: "nearest" }));
        },
      }
    );
  };
  return (
    <form
      id="quick-add"
      className="grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <textarea
        className="input"
        autoFocus
        rows={2}
        maxLength={200}
        aria-label="Issue title"
        placeholder="What needs to be done?"
        value={title}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <div className="row">
        <button className="btn btn-primary btn-sm" disabled={create.isPending}>Add issue</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function AddColumn() {
  const { orgId, projectId } = useProject();
  const create = useCreateColumn();
  const [name, setName] = useState<string | null>(null);
  if (name === null) {
    return (
      <button className="btn btn-ghost text-muted shrink-0" onClick={() => setName("")}>
        <Plus size={16} />
        Add column
      </button>
    );
  }
  return (
    <form
      className="column gap-1.5 self-start p-2"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate({ orgId, projectId, name: name.trim() }, { onSuccess: () => setName(null) });
      }}
    >
      <input
        className="input"
        autoFocus
        required
        maxLength={100}
        aria-label="Column name"
        placeholder="Column name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setName(null);
          }
        }}
      />
      <div className="row">
        <button className="btn btn-primary btn-sm" disabled={create.isPending}>Add column</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setName(null)}>Cancel</button>
      </div>
    </form>
  );
}
