"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Diamond } from "lucide-react";
import { useProject } from "@/hooks/use-project";
import { useShell } from "@/components/shell/app-shell";
import { FilterBar, useIssueFilters } from "@/components/issues/filter-bar";
import { usePlanning } from "@/components/issues/planning";
import { issueKey, matchesFilters } from "@/lib/issues";

const day = (d: Date) => d.toISOString().slice(0, 10);

export default function Plan() {
  const { projectId, issues } = useProject();
  const { openIssue } = useShell();
  const filters = useIssueFilters();
  const { items } = usePlanning(projectId);
  const [offset, setOffset] = useState(0);
  const [timeline, setTimeline] = useState(false);
  const now = new Date();
  const at = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, n));
  const month = at(1);
  const total = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  const first = day(month), last = day(at(total));
  const days = Array.from({ length: total }, (_, i) => day(at(i + 1)));
  const milestones = items.filter((m) => m.target && m.target >= first && m.target <= last);
  const visible = issues.filter((i) => matchesFilters(i, filters));
  const scheduled = visible.filter((i) => (i.startOn ?? i.dueDate ?? "") <= last && (i.dueDate ?? i.startOn ?? "") >= first)
    .sort((a, b) => (a.startOn ?? a.dueDate!).localeCompare(b.startOn ?? b.dueDate!));
  const unscheduled = visible.filter((i) => !i.startOn && !i.dueDate);
  return <>
    <FilterBar projectId={projectId} />
    <div className="page-body">
      <div className="row mb-5 flex-wrap">
        <button className="icon-btn" aria-label="Previous month" onClick={() => setOffset(offset - 1)}><ChevronLeft size={16} /></button>
        <h2 className="min-w-36 text-center text-lg font-semibold">{month.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
        <button className="icon-btn" aria-label="Next month" onClick={() => setOffset(offset + 1)}><ChevronRight size={16} /></button>
        <button className="btn btn-sm" onClick={() => setOffset(0)}>Today</button>
        <span className="flex-1" />
        {["Calendar", "Timeline"].map((title, i) => <button key={title} className={`btn ${timeline === !!i ? "btn-primary" : ""}`} aria-pressed={timeline === !!i} onClick={() => setTimeline(!!i)}>{title}</button>)}
      </div>
      {!timeline && <div className="grid gap-4 md:hidden">
        {days.filter((d) => milestones.some((m) => m.target === d) || scheduled.some((i) => (i.dueDate ?? i.startOn) === d)).map((d) =>
          <div className="border-line border-t pt-3" key={d}>
            <h3 className="text-muted mb-1 font-medium">{new Date(d).toLocaleDateString("en", {weekday:"long", month:"short", day:"numeric", timeZone:"UTC"})}</h3>
            {milestones.filter((m) => m.target === d).map((m) => <p key={m.id} className="text-link">◆ {m.name}</p>)}
            {scheduled.filter((i) => (i.dueDate ?? i.startOn) === d).map((i) => <button key={i.id} className="block py-1 text-left" onClick={() => openIssue(i.id)}>{i.title}</button>)}
          </div>)}
        {!scheduled.length && !milestones.length && <p className="text-muted">No dates in this month.</p>}
      </div>}
      <div className={`border-line overflow-auto rounded-xl border ${timeline ? "" : "hidden md:block"}`}>
        {timeline ? <div className="min-w-[936px]">
          <div className="bg-surface-2 text-muted grid grid-cols-[220px_1fr] py-3 text-xs">
            <span className="px-4">Issue · start to due date</span>
            <div className="flex">{days.map((d) => <span className="flex-1 text-center tabular-nums" key={d}>{Number(d.slice(-2))}</span>)}</div>
          </div>
          {milestones.map((m) => <div className="border-line grid grid-cols-[220px_1fr] border-t py-3" key={m.id}>
            <span className="text-link truncate px-4">{m.name}</span>
            <div className="relative"><Diamond size={15} className="text-link absolute -translate-x-1/2 fill-current" style={{ left: (days.indexOf(m.target!) + .5) * 100 / total + "%" }} /></div>
          </div>)}
          {scheduled.map((issue) => {
            const start = Math.max(0, days.indexOf(issue.startOn ?? issue.dueDate!));
            const end = (issue.dueDate ?? issue.startOn!) > last ? total : days.indexOf(issue.dueDate ?? issue.startOn!) + 1;
            return <button key={issue.id} onClick={() => openIssue(issue.id)} className="border-line hover:bg-surface-2 grid w-full grid-cols-[220px_1fr] border-t text-left" title={`${issue.title} · ${issue.startOn ?? "…"} – ${issue.dueDate ?? "…"}`}>
              <span className="truncate px-4 py-3">{issue.title}</span>
              <span className="relative" style={{ backgroundImage: `repeating-linear-gradient(to right,var(--border) 0 1px,transparent 1px ${100 / total}%)` }}>
                <span className="absolute top-2.5 h-5 rounded-md" style={{ left: start * 100 / total + "%", width: (end - start) * 100 / total + "%", background: issue.status === "DONE" ? "var(--green)" : issue.blockerId ? "var(--amber)" : "#177895" }} />
              </span>
            </button>;
          })}
          {!scheduled.length && <p className="text-muted p-6">No scheduled issues in this month.</p>}
        </div> : <div className="bg-surface-2 grid min-w-[770px] grid-cols-7">
          {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((d) => <strong key={d} className="text-muted px-3 py-2 text-xs">{d}</strong>)}
          {days.map((d, n) => <div key={d} style={{ gridColumnStart: n === 0 ? (month.getUTCDay() + 6) % 7 + 1 : undefined, background: "var(--background)" }}
            className="border-line min-h-28 min-w-0 space-y-1 border-t border-l p-2">
            <span className={day(now) === d ? "inline-grid size-6 place-items-center rounded-full bg-[#0e5a73] text-white" : "text-muted"}>{n + 1}</span>
            {milestones.filter((m) => m.target === d).map((m) => <p key={m.id} className="text-link break-words text-xs font-semibold">◆ {m.name}</p>)}
            {scheduled.filter((i) => (i.dueDate ?? i.startOn) === d).map((i) =>
              <button className="text-link block w-full truncate rounded bg-[var(--accent-soft)] p-1 text-left text-xs hover:underline" key={i.id} title={issueKey(i.id) + " · " + i.title}
                onClick={() => openIssue(i.id)}>{i.status === "DONE" ? "✓ " : ""}{i.title}</button>)}
          </div>)}
        </div>}
      </div>
      <p className="text-muted mt-3 text-xs">{timeline ? "Green bars are complete, amber bars have blockers. Select a row to edit its dates." : "Issues appear on their due date, or start date when no deadline is set. Dates use UTC."}</p>
      <details className="mt-6"><summary className="cursor-pointer font-semibold">Unscheduled · {unscheduled.length}</summary>
        {unscheduled.map((i) => <button key={i.id} className="plain-row w-full" onClick={() => openIssue(i.id)}>{issueKey(i.id)} · {i.title}</button>)}
      </details>
    </div>
  </>;
}
