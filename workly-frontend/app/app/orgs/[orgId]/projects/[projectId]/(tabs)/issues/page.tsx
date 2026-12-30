"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { useProjectMembers } from "@/hooks/use-queries";
import { useProject } from "@/hooks/use-project";
import { useUrlState } from "@/hooks/use-url-state";
import { plural } from "@/lib/format";
import { byBoardOrder, columnLabel, hasFilters, issueKey, matchesFilters, PRIORITIES, priorityLabel, priorityRank, sumPoints } from "@/lib/issues";
import type { IssueResponse } from "@/lib/types";
import { clearedFilters, FilterBar, useIssueFilters } from "@/components/issues/filter-bar";
import { onRowClick } from "@/components/issues/issue-row";
import { useIssueMenus } from "@/components/issues/pickers";
import { NewIssueButton } from "@/components/shell/page-header";
import { useShell } from "@/components/shell/app-shell";
import { MenuItem, useMenu } from "@/components/ui/menu";
import { Avatar, DueDate, Empty, LabelChips, PriorityIcon, StatusIcon } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

type SortKey = "id" | "title" | "status" | "priority" | "assignee" | "sprint" | "due" | "points";
interface Group {
  id: string | number;
  title: ReactNode;
  includes: (issue: IssueResponse) => boolean;
}

const HEADINGS: [SortKey, string, string, string?][] = [
  ["id", "Key", "col-key", "80px"],
  ["title", "Title", ""],
  ["status", "Status", "col-status", "128px"],
  ["priority", "Priority", "col-priority", "108px"],
  ["assignee", "Assignee", "col-assignee", "148px"],
  ["sprint", "Sprint", "col-sprint", "112px"],
  ["due", "Due", "col-due", "92px"],
  ["points", "Points", "col-points num", "96px"],
];
const GROUP_NAMES: Record<string, string> = { status: "Status", assignee: "Assignee", priority: "Priority", sprint: "Sprint", none: "Nothing" };

export default function IssueListPage() {
  const { orgId, projectId, issues: all, columns, sprints } = useProject();
  const { memberName } = useWorkspace();
  const { data: members = [] } = useProjectMembers(orgId, projectId);
  const [params, setParams] = useUrlState();
  const filters = useIssueFilters();
  const openMenu = useMenu();
  const table = useRef<HTMLTableElement>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [closed, setClosed] = useState<Set<string>>(new Set());

  const groupBy = params.get("group") && GROUP_NAMES[params.get("group")!] ? params.get("group")! : "status";
  const sortParam = params.get("sort") ?? "";
  const descending = sortParam.startsWith("-");
  const sortKey = sortParam.replace("-", "");
  const columnRank = new Map(columns.map((c, index) => [c.id, index]));
  const sprintName = (id: number | null) => sprints.find((s) => s.id === id)?.name;

  const compare = (a: IssueResponse, b: IssueResponse) => {
    const value = (i: IssueResponse): string | number =>
      ({
        id: i.id,
        title: i.title.toLowerCase(),
        status: columnRank.get(i.columnId) ?? 0,
        priority: priorityRank(i.priority),
        assignee: memberName(i.assigneeId) ?? "\uffff",
        sprint: sprintName(i.sprintId) ?? "\uffff",
        due: i.dueDate ?? "\uffff",
        points: i.storyPoints ?? 0,
      })[sortKey as SortKey] ?? columnRank.get(i.columnId) ?? 0;
    const [x, y] = [value(a), value(b)];
    return (x < y ? -1 : x > y ? 1 : 0) * (descending ? -1 : 1) || byBoardOrder(a, b);
  };

  const issues = all.filter((i) => matchesFilters(i, filters)).sort(compare);
  // Rows that a filter hides must not change in a bulk edit.
  const selected = issues.filter((i) => checked.has(i.id));

  const groups: Group[] = {
    status: columns.map((c) => ({
      id: c.id,
      title: <><StatusIcon column={c.name} />{columnLabel(c.name)}</>,
      includes: (i: IssueResponse) => i.columnId === c.id,
    })),
    assignee: [
      ...members.map((m) => ({
        id: m.userId,
        title: <><Avatar id={m.userId} name={m.userName} />{m.userName}</>,
        includes: (i: IssueResponse) => (i.assigneeId === m.userId || i.collaboratorIds.includes(m.userId)),
      })),
      { id: 0, title: <><Avatar />Unassigned</>, includes: (i: IssueResponse) => !i.assigneeId && !i.collaboratorIds.length },
    ],
    priority: PRIORITIES.map((p) => ({
      id: p.id,
      title: <><PriorityIcon priority={p.id} />{p.label}</>,
      includes: (i: IssueResponse) => i.priority === p.id,
    })),
    sprint: [
      ...sprints.map((s) => ({ id: s.id, title: s.name, includes: (i: IssueResponse) => i.sprintId === s.id })),
      { id: 0, title: "No sprint", includes: (i: IssueResponse) => !i.sprintId },
    ],
    none: [{ id: "all", title: null, includes: () => true }],
  }[groupBy]!;

  useVisibleColSpan(table);

  // Escape clears the selection before it closes the panel.
  const hasSelection = selected.length > 0;
  useEffect(() => {
    if (!hasSelection) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("[role=dialog], [role=menu]")) return;
      if ((event.target as Element).matches("input:not([type=checkbox]), textarea")) return;
      event.preventDefault();
      setChecked(new Set());
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [hasSelection]);

  const sortBy = (key: SortKey) =>
    setParams({ sort: sortKey !== key ? key : descending ? null : `-${key}` });
  const toggleGroup = (id: string) =>
    setClosed((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      <FilterBar projectId={projectId}>
        <button
          className="btn btn-sm"
          onClick={(e) =>
            openMenu(
              e.currentTarget,
              Object.entries(GROUP_NAMES).map(([id, name]) => (
                <MenuItem key={id} checked={id === groupBy} onSelect={() => setParams({ group: id === "status" ? null : id })}>
                  {name}
                </MenuItem>
              ))
            )
          }
        >
          Group by: {GROUP_NAMES[groupBy]}
          <ChevronDown size={16} />
        </button>
      </FilterBar>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className={`page-body p-0 ${hasSelection ? "pb-[70px]" : ""}`}>
          {issues.length > 0 && (
            <table className="data-table list" ref={table}>
              <thead>
                <tr>
                  <th className="w-11">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={selected.length === issues.length}
                      onChange={(e) => setChecked(new Set(e.target.checked ? issues.map((i) => i.id) : []))}
                    />
                  </th>
                  {HEADINGS.map(([key, name, className, width]) => (
                    <th
                      key={key}
                      className={className}
                      style={width && key !== "status" && key !== "due" ? { width } : undefined}
                      aria-sort={sortKey === key ? (descending ? "descending" : "ascending") : undefined}
                    >
                      <button onClick={() => sortBy(key)}>
                        {name}
                        {sortKey === key && (descending ? " ↓" : " ↑")}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => {
                  const rows = issues.filter(group.includes);
                  const id = `${groupBy}:${group.id}`;
                  const isClosed = closed.has(id);
                  if (!rows.length) return null;
                  return [
                    group.title && (
                      <tr key={id} className="group-row">
                        <td>
                          <button className="row" aria-expanded={!isClosed} onClick={() => toggleGroup(id)}>
                            {isClosed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                            {group.title}
                            <span className="text-muted font-normal">
                              {rows.length}
                              {sumPoints(rows) > 0 && `, ${plural(sumPoints(rows), "point")}`}
                            </span>
                          </button>
                        </td>
                      </tr>
                    ),
                    ...(isClosed
                      ? []
                      : rows.map((issue) => (
                          <ListRow
                            key={issue.id}
                            issue={issue}
                            column={columns.find((c) => c.id === issue.columnId)?.name}
                            sprint={sprintName(issue.sprintId)}
                            checked={checked.has(issue.id)}
                            onCheck={(on) =>
                              setChecked((old) => {
                                const next = new Set(old);
                                if (on) next.add(issue.id);
                                else next.delete(issue.id);
                                return next;
                              })
                            }
                          />
                        ))),
                  ];
                })}
              </tbody>
            </table>
          )}
          {!issues.length &&
            (hasFilters(filters) ? (
              <Empty title="No issues match these filters" action={<button className="btn" onClick={() => setParams(clearedFilters)}>Clear filters</button>}>
                Change or clear the filters to see more.
              </Empty>
            ) : (
              <Empty title="No issues in this project" action={<NewIssueButton />}>
                Create the first issue to start planning.
              </Empty>
            ))}
        </div>
        {hasSelection && <BulkBar issues={selected} onClear={() => setChecked(new Set())} />}
      </div>
    </>
  );
}

/** Group headings span the columns that are visible, because narrow windows hide some. */
function useVisibleColSpan(ref: React.RefObject<HTMLTableElement | null>) {
  useLayoutEffect(() => {
    const table = ref.current;
    if (!table) return;
    const update = () => {
      const visible = [...table.querySelectorAll("thead th")].filter((th) => getComputedStyle(th).display !== "none").length;
      table.querySelectorAll<HTMLTableCellElement>(".group-row td").forEach((cell) => (cell.colSpan = visible));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(table);
    return () => observer.disconnect();
  });
}

interface ListRowProps {
  issue: IssueResponse;
  column?: string;
  sprint?: string;
  checked: boolean;
  onCheck: (on: boolean) => void;
}

function ListRow({ issue, column, sprint, checked, onCheck }: ListRowProps) {
  const { memberName } = useWorkspace();
  const { openIssue, openIssueId } = useShell();
  const menus = useIssueMenus();
  const assignee = memberName(issue.assigneeId);
  const open = () => openIssue(issue.id);
  const cell = (name: string, menu: keyof typeof menus, content: ReactNode) => (
    <button className="cell-btn" aria-label={`Change ${name} of ${issueKey(issue.id)}`} onClick={(e) => menus[menu](e, [issue])}>
      {content}
    </button>
  );
  return (
    <tr data-issue={issue.id} data-current={openIssueId === issue.id} onClick={onRowClick(open)}>
      <td>
        <input type="checkbox" aria-label={`Select ${issueKey(issue.id)}`} checked={checked} onChange={(e) => onCheck(e.target.checked)} />
      </td>
      <td className="key col-key">{issueKey(issue.id)}</td>
      <td>
        <div className="row gap-3">
          <button className="issue-title" onClick={open}>{issue.title}</button>
          <span className="row col-labels shrink-0">
            <LabelChips labels={issue.labels.slice(0, 2)} />
          </span>
        </div>
      </td>
      <td className="col-status">{cell("status", "column", <><StatusIcon column={column} status={issue.status} /><span>{column && columnLabel(column)}</span></>)}</td>
      <td className="col-priority">{cell("priority", "priority", <><PriorityIcon priority={issue.priority} /><span>{priorityLabel(issue.priority)}</span></>)}</td>
      <td className="col-assignee">
        {cell("assignee", "assignee", <><Avatar id={issue.assigneeId} name={assignee} /><span className={assignee ? "" : "text-muted"}>{assignee ?? "Unassigned"}</span></>)}
      </td>
      <td className="col-sprint">{cell("sprint", "sprint", <span className={sprint ? "" : "text-faint"}>{sprint ?? "None"}</span>)}</td>
      <td className="col-due">{cell("due date", "due", issue.dueDate ? <DueDate issue={issue} /> : <span className="text-faint">None</span>)}</td>
      <td className="col-points num">
        {cell("estimate", "estimate", <span className={`ml-auto ${issue.storyPoints ? "" : "text-faint"}`}>{issue.storyPoints || "None"}</span>)}
      </td>
    </tr>
  );
}

function BulkBar({ issues, onClear }: { issues: IssueResponse[]; onClear: () => void }) {
  const menus = useIssueMenus();
  const actions: [keyof typeof menus, string, boolean?][] = [
    ["column", "Status"],
    ["assignee", "Assignee"],
    ["priority", "Priority"],
    ["sprint", "Sprint", true],
    ["due", "Due", true],
  ];
  return (
    <div className="bulk-bar" role="toolbar" aria-label="Edit selected issues">
      <b className="mr-1.5">{issues.length} selected</b>
      {actions.map(([menu, name, wide]) => (
        <button key={menu} className={`btn btn-sm ${wide ? "wide-only" : ""}`} onClick={(e) => menus[menu](e, issues)}>
          {name}
        </button>
      ))}
      <button className="icon-btn" aria-label="Clear selection" onClick={onClear}>
        <X size={16} />
      </button>
    </div>
  );
}
