"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { useColumns, useLabels, useProjectMembers, useSprints } from "@/hooks/use-queries";
import { useIssueActions } from "@/hooks/use-issue-actions";
import { dayFromToday, daysUntilWeekday, formatDay, plural } from "@/lib/format";
import { columnLabel, PRIORITIES, priorityLabel } from "@/lib/issues";
import type { ColumnResponse, IssueResponse, LabelResponse, Priority, SprintResponse } from "@/lib/types";
import { MenuItem, MenuLabel, MenuSeparator, useMenu } from "@/components/ui/menu";
import { Avatar, PriorityIcon, StatusIcon, Swatch } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

/* Menu contents. The new issue dialog and the edit menus below share them. */

interface Picker<T> {
  value: T;
  onSelect: (value: T) => void;
}
interface InProject {
  projectId: number;
}

const Note = ({ loading, children }: { loading: boolean; children: ReactNode }) => (
  <MenuLabel>{loading ? "Loading" : children}</MenuLabel>
);

export function ColumnMenu({ projectId, value, onSelect }: InProject & { value?: number; onSelect: (column: ColumnResponse) => void }) {
  const { data = [], isLoading } = useColumns(useWorkspace().orgId, projectId);
  if (!data.length) return <Note loading={isLoading}>This board has no columns</Note>;
  return data.map((c) => (
    <MenuItem key={c.id} icon={<StatusIcon column={c.name} />} checked={c.id === value} onSelect={() => onSelect(c)}>
      {columnLabel(c.name)}
    </MenuItem>
  ));
}

export const PriorityMenu = ({ value, onSelect }: { value?: Priority; onSelect: (value: Priority) => void }) =>
  PRIORITIES.map((p) => (
    <MenuItem key={p.id} icon={<PriorityIcon priority={p.id} />} checked={p.id === value} onSelect={() => onSelect(p.id)}>
      {p.label}
    </MenuItem>
  ));

export function AssigneeMenu({ projectId, value, onSelect }: InProject & Picker<number | null | undefined>) {
  const { data = [] } = useProjectMembers(useWorkspace().orgId, projectId);
  return (
    <>
      <MenuItem icon={<Avatar />} checked={value === null} onSelect={() => onSelect(null)}>
        Unassigned
      </MenuItem>
      {data.map((m) => (
        <MenuItem key={m.userId} icon={<Avatar id={m.userId} name={m.userName} />} checked={m.userId === value} onSelect={() => onSelect(m.userId)}>
          {m.userName}
        </MenuItem>
      ))}
    </>
  );
}

export function SprintMenu({ projectId, value, onSelect }: InProject & { value?: number | null; onSelect: (sprint: SprintResponse | null) => void }) {
  const { data = [] } = useSprints(useWorkspace().orgId, projectId);
  return (
    <>
      <MenuItem checked={value === null} onSelect={() => onSelect(null)}>
        No sprint
      </MenuItem>
      {(data as SprintResponse[])
        .filter((s) => s.status !== "COMPLETED")
        .map((s) => (
          <MenuItem key={s.id} checked={s.id === value} onSelect={() => onSelect(s)}>
            {s.name}
          </MenuItem>
        ))}
    </>
  );
}

export const EstimateMenu = ({ value, onSelect }: Picker<number | null | undefined>) => (
  <>
    <MenuItem checked={value === null} onSelect={() => onSelect(null)}>
      No estimate
    </MenuItem>
    {[1, 2, 3, 5, 8, 13].map((points) => (
      <MenuItem key={points} checked={points === value} onSelect={() => onSelect(points)}>
        {plural(points, "point")}
      </MenuItem>
    ))}
  </>
);

export function DueMenu({ value, onSelect }: Picker<string | null | undefined>) {
  const openMenu = useMenu();
  const shortcuts: [string, number][] = [
    ["Today", 0],
    ["Tomorrow", 1],
    ["Friday", daysUntilWeekday(5)],
    ["Next Monday", daysUntilWeekday(1)],
    ["In two weeks", 14],
  ];
  return (
    <>
      {shortcuts.map(([name, offset]) => {
        const day = dayFromToday(offset);
        return (
          <MenuItem key={name} checked={day === value} onSelect={() => onSelect(day)}>
            {name}, {formatDay(day)}
          </MenuItem>
        );
      })}
      <MenuSeparator />
      <label className="field px-2 pt-1 pb-1.5">
        <span className="text-muted">Pick a date</span>
        {/* The menu reads letters and arrows as navigation, so keep them in the field. Escape still closes it. */}
        <input
          type="date"
          className="input"
          defaultValue={value ?? ""}
          max="9999-12-31"
          // A year is typed digit by digit, so skip dates such as 0020-05-01.
          onChange={(e) => e.target.value >= "1970" && onSelect(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") openMenu(e.currentTarget, null);
            if (e.key !== "Escape") e.stopPropagation();
          }}
        />
      </label>
      <MenuItem onSelect={() => onSelect(null)}>No due date</MenuItem>
    </>
  );
}

export function LabelMenu({ projectId, value, onChange }: InProject & { value: LabelResponse[]; onChange: (labels: LabelResponse[]) => void }) {
  const { data = [], isLoading } = useLabels(useWorkspace().orgId, projectId);
  const [selected, setSelected] = useState(value);
  if (!data.length) return <Note loading={isLoading}>No labels yet. Add them in project settings.</Note>;
  return (data as LabelResponse[]).map((label) => {
    const on = selected.some((l) => l.id === label.id);
    return (
      <MenuItem
        key={label.id}
        icon={<Swatch color={label.color} size={10} />}
        checked={on}
        keepOpen
        onSelect={() => {
          const next = on ? selected.filter((l) => l.id !== label.id) : [...selected, label];
          setSelected(next);
          onChange(next);
        }}
      >
        {label.name}
      </MenuItem>
    );
  });
}

/* ---------- Menus that change existing issues, one or many ---------- */

/** The value that all issues share. Undefined when they differ. */
function shared<K extends keyof IssueResponse>(issues: IssueResponse[], key: K): IssueResponse[K] | undefined {
  return issues.every((i) => i[key] === issues[0][key]) ? issues[0][key] : undefined;
}

/** All issues in one call must belong to the same project. */
export function useIssueMenus() {
  const { orgId, memberName } = useWorkspace();
  const { edit, move } = useIssueActions(orgId);
  const openMenu = useMenu();
  const menu =
    (content: (issues: IssueResponse[], projectId: number) => ReactNode) =>
    (event: MouseEvent<HTMLElement>, issues: IssueResponse[]) =>
      openMenu(event.currentTarget, content(issues, issues[0].projectId));

  return {
    column: menu((issues, projectId) => (
      <ColumnMenu projectId={projectId} value={shared(issues, "columnId")} onSelect={(column) => void move(issues, column)} />
    )),
    priority: menu((issues) => (
      <PriorityMenu
        value={shared(issues, "priority")}
        onSelect={(priority) => void edit(issues, { priority }, `Priority set to ${priorityLabel(priority)}`)}
      />
    )),
    assignee: menu((issues, projectId) => (
      <AssigneeMenu
        projectId={projectId}
        value={shared(issues, "assigneeId")}
        onSelect={(id = null) => void edit(issues, { assigneeId: id }, id ? `Assigned to ${memberName(id)}` : "Assignee removed")}
      />
    )),
    sprint: menu((issues, projectId) => (
      <SprintMenu
        projectId={projectId}
        value={shared(issues, "sprintId")}
        onSelect={(sprint) => void edit(issues, { sprintId: sprint?.id ?? null }, `Moved to ${sprint?.name ?? "backlog"}`)}
      />
    )),
    estimate: menu((issues) => (
      <EstimateMenu
        value={shared(issues, "storyPoints")}
        onSelect={(points = null) =>
          void edit(issues, { storyPoints: points }, points ? `Estimate set to ${plural(points, "point")}` : "Estimate removed")
        }
      />
    )),
    due: menu((issues) => <DueEditor issues={issues} save={edit} />),
    labels: menu((issues, projectId) => (
      <LabelMenu projectId={projectId} value={issues[0].labels} onChange={(labels) => void edit(issues, { labels })} />
    )),
  };
}

/** Remembers the last saved date, because typing a date can report the same day twice. */
function DueEditor({ issues, save }: { issues: IssueResponse[]; save: ReturnType<typeof useIssueActions>["edit"] }) {
  const value = shared(issues, "dueDate");
  const [saved, setSaved] = useState(value);
  return (
    <DueMenu
      value={saved}
      onSelect={(day = null) => {
        if (day === saved) return;
        setSaved(day);
        void save(issues, { dueDate: day }, day ? `Due date set to ${formatDay(day)}` : "Due date removed");
      }}
    />
  );
}
