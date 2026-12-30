"use client";

import { useState } from "react";
import { useProject } from "@/hooks/use-project";
import { useProjectMembers } from "@/hooks/use-queries";
import { usePlanning } from "@/components/issues/planning";
import { FilterBar, useIssueFilters } from "@/components/issues/filter-bar";
import { isLate, isOpen, matchesFilters, STATUSES, sumPoints, PRIORITIES } from "@/lib/issues";

const widgets = ["Workload", "Progress", "Milestones", "Priorities", "Issue types", "Upcoming releases"];

function Meter({ name, value, max, caption, color = "#177895" }: { name: string; value: number; max: number; caption: string; color?: string }) {
  return <div className="my-4">
    <p className="row mb-1 justify-between"><span className="truncate">{name}</span><span className="text-muted shrink-0 text-xs tabular-nums">{caption}</span></p>
    <div className="bg-surface-3 h-2 overflow-hidden rounded"><div className="h-full rounded" style={{ width: value * 100 / Math.max(1,max) + "%", background: color }} /></div>
  </div>;
}

export default function Reports() {
  const { orgId, projectId, issues } = useProject();
  const { items, change } = usePlanning(projectId);
  const { data: members = [] } = useProjectMembers(orgId, projectId);
  const filters = useIssueFilters();
  const [selected, setSelected] = useState(widgets);
  const [name, setName] = useState("");
  const dashboards = items.filter((i) => i.category === "dashboard");
  const list = issues.filter((i) => matchesFilters(i, filters));
  const open = list.filter(isOpen);
  const workload = members.map((member) => ({ name: member.userName, issues: open.filter((i) => i.assigneeId === member.userId || i.collaboratorIds.includes(member.userId)) }));
  workload.push({ name: "Unassigned", issues: open.filter((i) => !i.assigneeId && !i.collaboratorIds.length) });
  const largest = Math.max(1, ...workload.map((w) => w.issues.length));
  const metrics = [["Open issues", open.length],["Open points",sumPoints(open)],["Overdue", open.filter(isLate).length],["Completed",list.length - open.length]];
  return <>
    <FilterBar projectId={projectId} />
    <div className="page-body">
      <div className="row mb-5 flex-wrap">
        <h2 className="flex-1 text-lg font-semibold">Project dashboard</h2>
        {dashboards.map((d) => <button className="btn btn-sm" key={d.id} onClick={() => setSelected(widgets.filter((w) => d.detail.split("|").includes(w)))}>{d.name}</button>)}
      </div>
      <details className="border-line mb-5 rounded-lg border p-3">
        <summary className="cursor-pointer font-medium">Customize dashboard</summary>
        <div className="row my-4 flex-wrap">{widgets.map((w) => <label key={w} className="row mr-2">
          <input type="checkbox" checked={selected.includes(w)} onChange={(e) => setSelected(e.target.checked ? [...selected,w] : selected.filter((s) => s !== w))} />{w}
        </label>)}</div>
        <form className="row flex-wrap" onSubmit={(e) => {
          e.preventDefault();
          change.mutate({ name, category: "dashboard", detail: selected.join("|") }, { onSuccess: () => setName("") });
        }}>
          <input className="input max-w-60" placeholder="Dashboard name" aria-label="Dashboard name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={90} />
          <button className="btn btn-primary" disabled={!selected.length || change.isPending}>Save dashboard</button>
          <button type="button" className="btn" onClick={() => setSelected(widgets)}>Show all</button>
        </form>
        <p className="text-muted mt-2">Your dashboard stores widgets. Use Views to save filters separately.</p>
        {dashboards.map((d) => <button key={d.id} onClick={() => change.mutate(d.id)} className="text-link mt-3 mr-3">Remove {d.name}</button>)}
      </details>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(([title,count]) => <div key={title} className="bg-surface-2 rounded-xl p-5"><p className="text-muted">{title}</p><strong className="mt-2 block text-3xl tabular-nums">{count}</strong></div>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {widgets.filter((w) => selected.includes(w)).map((w) => {
          const targets = items.filter((i) => i.category === (w === "Milestones" ? "milestone" : "release")).sort((a,b) => a.target!.localeCompare(b.target!));
          return <section className="border-line min-w-0 rounded-xl border p-5" key={w}>
            <h2 className="text-base font-semibold">{w}</h2>
            {w === "Workload" ? <>
              <p className="text-muted text-xs">Shared issues count for each assignee.</p>
              {workload.map((m,n) => <Meter key={n} name={m.name} value={m.issues.length} max={largest} caption={m.issues.length + " open · " + sumPoints(m.issues) + " pts"} />)}
            </> : w === "Progress" || w === "Priorities" || w === "Issue types" ?
              (w === "Progress" ? STATUSES : w === "Priorities" ? PRIORITIES.map((p) => ({ ...p, color: "#147c85" })) :
                ["Task","Bug","Story","Epic","Improvement"].map((id) => ({id,label:id,color:"#7159b7"}))).map((entry) => {
                const n = list.filter((i) => (w === "Progress" ? i.status : w === "Priorities" ? i.priority : i.kind) === entry.id).length;
                return <Meter key={entry.id} name={entry.label} value={n} max={list.length} caption={n + " / " + list.length} color={entry.color} />;
              }) : targets.length ? targets.map((t) => {
                const work = list.filter((i) => i.milestoneId === t.id);
                const n = work.filter((i) => !isOpen(i)).length;
                return <Meter key={t.id} name={t.name} value={n} max={work.length} caption={t.target + " · " + n + "/" + work.length + " done"} />;
              }) : <p className="text-muted mt-3">Set target dates in Project settings, then link issues to track progress.</p>}
          </section>;
        })}
      </div>
    </div>
  </>;
}
