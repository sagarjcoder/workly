"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Search } from "lucide-react";
import { useColumns, useLabels, useProjectMembers, useSprints } from "@/hooks/use-queries";
import { useUrlState } from "@/hooks/use-url-state";
import { columnLabel, FILTER_KEYS, hasFilters, PRIORITIES, readFilters, STATUSES, statusForColumn } from "@/lib/issues";
import { MenuItem, MenuLabel, useMenu } from "@/components/ui/menu";
import { Avatar, PriorityIcon, StatusIcon, Swatch } from "@/components/ui/pieces";
import { SavedViews } from './planning';
import { useWorkspace } from "@/components/workspace";

interface Option {
  id: string | number;
  label: string;
  icon?: ReactNode;
}

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

export function useIssueFilters() {
  const [params] = useUrlState();
  return useMemo(() => readFilters(params), [params]);
}

export const clearedFilters = Object.fromEntries(FILTER_KEYS.map((key) => [key, null]));

export function FilterBar({ projectId, hideStatus, children }: { projectId: number; hideStatus?: boolean; children?: ReactNode }) {
  const { orgId } = useWorkspace();
  const [, setParams] = useUrlState();
  const filters = useIssueFilters();
  const { data: members = [] } = useProjectMembers(orgId, projectId);
  const { data: columns = [] } = useColumns(orgId, projectId);
  const { data: labels = [] } = useLabels(orgId, projectId);
  const { data: sprints = [] } = useSprints(orgId, projectId);

  // Wait for a pause in typing. Browsers limit how often a page can change its URL.
  const [text, setText] = useState(filters.text);
  const [sentText, setSentText] = useState(filters.text);
  if (filters.text !== sentText) {
    setSentText(filters.text);
    setText(filters.text);
  }
  useEffect(() => {
    if (text === sentText) return;
    const timer = setTimeout(() => {
      setSentText(text);
      setParams({ q: text });
    }, 150);
    return () => clearTimeout(timer);
  }, [text, sentText, setParams]);

  const setList = (key: string, values: (string | number)[]) =>
    setParams({ [key]: values.join(","), ...(key === "column" && { columnId: null }) });
  const separateStatus = filters.status.length > 0 || columns.some((c) => !statusForColumn(c.name));
  const people: Option[] = [
    ...members.map((m) => ({ id: m.userId, label: m.userName, icon: <Avatar id={m.userId} name={m.userName} /> })),
    { id: 0, label: "Unassigned", icon: <Avatar /> },
  ];

  const filter = (key: "assignee" | "column" | "status" | "priority" | "label" | "sprint", name: string, options: Option[]) => (
    <FilterButton name={name} options={options} selected={filters[key]} onChange={(values) => setList(key, values)} />
  );

  return (
    <div className="toolbar">
      <label className="search">
        <Search size={16} />
        <input id="issue-filter" aria-label="Filter issues" placeholder="Filter issues" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <span className="avatar-filter hide-narrow">
        {people.slice(0, 8).map((p) => (
          <button
            key={p.id}
            aria-pressed={filters.assignee.includes(Number(p.id))}
            aria-label={p.id ? `Show issues for ${p.label}` : "Show unassigned issues"}
            title={p.label}
            onClick={() => setList("assignee", toggle(filters.assignee, Number(p.id)))}
          >
            <Avatar id={Number(p.id)} name={p.label} size={26} />
          </button>
        ))}
      </span>
      {people.length > 8 ? filter("assignee", "Assignee", people) : <span className="only-narrow">{filter("assignee", "Assignee", people)}</span>}
      {!hideStatus && filter("column", separateStatus ? "Column" : "Status", columns.map((c) => ({ id: c.id, label: columnLabel(c.name), icon: <StatusIcon column={c.name} /> })))}
      {separateStatus && filter("status", "Status", STATUSES.map((s) => ({ ...s, icon: <StatusIcon status={s.id} /> })))}
      {filter("priority", "Priority", PRIORITIES.map((p) => ({ ...p, icon: <PriorityIcon priority={p.id} /> })))}
      {filter("label", "Label", labels.map((l) => ({ id: l.id, label: l.name, icon: <Swatch color={l.color} size={10} /> })))}
      {filter("sprint", "Sprint", [...sprints.map((s) => ({ id: s.id, label: s.name })), { id: 0, label: "No sprint" }])}
      {hasFilters(hideStatus ? { ...filters, column: [] } : filters) && (
        <button className="btn btn-sm btn-ghost" onClick={() => setParams(clearedFilters)}>
          Clear filters
        </button>
      )}
      <span className="flex-1" />
      <SavedViews projectId={projectId} />
      {children}
    </div>
  );
}

interface FilterButtonProps {
  name: string;
  options: Option[];
  selected: (string | number)[];
  onChange: (values: (string | number)[]) => void;
}

function FilterButton({ name, options, selected, onChange }: FilterButtonProps) {
  const openMenu = useMenu();
  const summary = selected.length === 1 ? options.find((o) => o.id === selected[0])?.label ?? 1 : selected.length;
  return (
    <button
      className="btn btn-sm"
      data-on={selected.length > 0}
      onClick={(e) => openMenu(e.currentTarget, <FilterMenu options={options} selected={selected} onChange={onChange} />)}
    >
      {name}
      {selected.length > 0 && `: ${summary}`}
      <ChevronDown size={16} />
    </button>
  );
}

function FilterMenu({ options, selected, onChange }: Omit<FilterButtonProps, "name">) {
  const [values, setValues] = useState(selected);
  if (!options.length) return <MenuLabel>None in this project</MenuLabel>;
  return options.map((o) => (
    <MenuItem
      key={o.id}
      icon={o.icon}
      checked={values.includes(o.id)}
      keepOpen
      onSelect={() => {
        const next = toggle(values, o.id);
        setValues(next);
        onChange(next);
      }}
    >
      {o.label}
    </MenuItem>
  ));
}
