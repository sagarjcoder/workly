"use client";

import Link from "next/link";
import { useState } from "react";
import { X } from "lucide-react";
import { useSprintsOf } from "@/hooks/use-queries";
import { dayFromToday, daysUntil, formatDay, plural, weekday } from "@/lib/format";
import { byDueDate, isLate, isOpen, issueKey, sprintTimeLeft } from "@/lib/issues";
import type { IssueResponse, SprintResponse } from "@/lib/types";
import { IssueRow } from "@/components/issues/issue-row";
import { FailedProjects } from "@/components/projects/failed-projects";
import { NoProjects } from "@/components/projects/no-projects";
import { useShell } from "@/components/shell/app-shell";
import { NewIssueButton, PageHeader } from "@/components/shell/page-header";
import { Avatar, Empty, PointsMeter, Section } from "@/components/ui/pieces";
import { useColumnNames, useWorkspace } from "@/components/workspace";

const GROUPS: [string, (issue: IssueResponse) => boolean][] = [
  ["Overdue", isLate],
  ["Today", (i) => !!i.dueDate && daysUntil(i.dueDate) === 0],
  ["Next 7 days", (i) => !!i.dueDate && daysUntil(i.dueDate) > 0 && daysUntil(i.dueDate) < 8],
  ["Later", (i) => !!i.dueDate && daysUntil(i.dueDate) > 7],
  ["No due date", (i) => !i.dueDate],
];

export default function MyWorkPage() {
  const { projects, issues, userId, isLoading, error } = useWorkspace();
  const columnName = useColumnNames();
  const [view, setView] = useState<"assigneeId" | "reporterId">("assigneeId");
  const [day, setDay] = useState<number | null>(null);

  const mine = issues.filter((i) => (i[view] === userId || (view === "assigneeId" && i.collaboratorIds.includes(userId))) && isOpen(i)).sort(byDueDate);
  const dueOn = (offset: number) => mine.filter((i) => i.dueDate && daysUntil(i.dueDate) === offset);
  const shown = day === null ? mine : dueOn(day);
  const late = mine.filter(isLate).length;

  const viewButton = (value: typeof view, label: string) => (
    <button aria-pressed={view === value} onClick={() => { setView(value); setDay(null); }}>
      {label}
    </button>
  );

  return (
    <>
      <PageHeader
        title="My work"
        actions={
          <>
            <div className="segmented">
              {viewButton("assigneeId", "Assigned to me")}
              {viewButton("reporterId", "Reported by me")}
            </div>
            <NewIssueButton />
          </>
        }
      />
      <div className="page-body">
        <FailedProjects />
        {isLoading || error || !projects.length ? (
          <NoProjects />
        ) : (
          <div className="wrap with-aside">
            <div>
              <div className="row mb-2 min-h-7">
                <h2>Due in the next two weeks</h2>
                <span className="text-muted">
                  {plural(mine.length, "open issue")}
                  {late > 0 && <>, <span className="text-danger">{late} overdue</span></>}
                </span>
                <span className="flex-1" />
                {day !== null && (
                  <button className="btn btn-sm btn-ghost" onClick={() => setDay(null)}>
                    <X size={16} />
                    Show all
                  </button>
                )}
              </div>
              <Fortnight counts={Array.from({ length: 14 }, (_, offset) => dueOn(offset).length)} selected={day} onSelect={setDay} />
              {GROUPS.map(([name, belongs]) => {
                const group = shown.filter(belongs);
                return (
                  group.length > 0 && (
                    <Section key={name} title={name === "Overdue" ? <span className="text-danger">{name}</span> : name} note={group.length}>
                      <div className="rows">
                        {group.map((i) => (
                          <IssueRow key={i.id} issue={i} column={columnName(i.columnId)} showProject hideAssignee={view === "assigneeId"} />
                        ))}
                      </div>
                    </Section>
                  )
                );
              })}
              {!shown.length && (
                <Empty title="Nothing due here">
                  {day !== null ? "No issues are due on this day." : view === "assigneeId" ? "No open issues are assigned to you." : "You have not reported any open issues."}
                </Empty>
              )}
            </div>
            <aside>
              <ActiveSprints />
              <InReview />
            </aside>
          </div>
        )}
      </div>
    </>
  );
}

function Fortnight({ counts, selected, onSelect }: { counts: number[]; selected: number | null; onSelect: (day: number | null) => void }) {
  const most = Math.max(1, ...counts);
  return (
    <div className="fortnight">
      {counts.map((count, offset) => {
        const day = dayFromToday(offset);
        return (
          <button
            key={day}
            data-today={offset === 0}
            data-weekend={weekday(day) % 6 === 0}
            aria-pressed={selected === offset}
            aria-label={`${formatDay(day, { weekday: "long", month: "long", day: "numeric" })}, ${plural(count, "issue")} due`}
            onClick={() => onSelect(selected === offset ? null : offset)}
          >
            {offset ? formatDay(day, { weekday: "short" }) : "Today"}
            <b>{Number(day.slice(8))}</b>
            {count > 0 && <span style={{ height: 18 + (count / most) * 6 }}>{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

function ActiveSprints() {
  const { orgId, projects } = useWorkspace();
  const { items } = useSprintsOf(orgId, projects.map((p) => p.id));
  const active = (items as SprintResponse[]).filter((s) => s.status === "ACTIVE");
  return (
    <Section title="Active sprints">
      {active.map((sprint) => {
        const left = sprintTimeLeft(sprint);
        return (
          <Link key={sprint.id} href={`/app/orgs/${orgId}/projects/${sprint.projectId}/sprints`} className="border-line-soft grid gap-1.5 border-t py-2.5">
            <span className="row">
              <span className="flex-1 truncate font-medium">{projects.find((p) => p.id === sprint.projectId)?.name}</span>
              <span className={left.late ? "text-danger" : "text-muted"}>{left.text}</span>
            </span>
            <PointsMeter done={sprint.pointsDone} total={sprint.pointsTotal} />
            <span className="row text-muted">
              <span className="flex-1 truncate">{sprint.name}</span>
              {sprint.pointsDone} of {sprint.pointsTotal} points
            </span>
          </Link>
        );
      })}
      {!active.length && <p className="text-muted">No active sprints in your projects.</p>}
    </Section>
  );
}

function InReview() {
  const { issues, projects, userId, memberName } = useWorkspace();
  const { openIssue } = useShell();
  const waiting = issues.filter((i) => i.status === "IN_REVIEW" && i.reporterId === userId && i.assigneeId !== userId && !i.collaboratorIds.includes(userId));
  if (!waiting.length) return null;
  return (
    <Section title="In review, reported by you" note={waiting.length}>
      {waiting.slice(0, 8).map((i) => (
        <div key={i.id} className="activity border-line-soft border-t">
          <Avatar id={i.assigneeId} name={memberName(i.assigneeId)} />
          <button className="flex-1" onClick={() => openIssue(i.id)}>
            <span className="block font-medium">{i.title}</span>
            <span className="text-muted">
              {issueKey(i.id)}, {projects.find((p) => p.id === i.projectId)?.name}
            </span>
          </button>
        </div>
      ))}
    </Section>
  );
}
