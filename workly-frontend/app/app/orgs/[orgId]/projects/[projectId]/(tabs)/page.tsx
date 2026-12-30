"use client";

import Link from "next/link";
import { useActivity, useProjectMembers } from "@/hooks/use-queries";
import { useProject } from "@/hooks/use-project";
import { formatDay, plural, timeAgo } from "@/lib/format";
import { columnLabel, isLate, isOpen, needsAttention, sprintTimeLeft } from "@/lib/issues";
import type { ActivityResponse, SprintResponse } from "@/lib/types";
import { IssueRow } from "@/components/issues/issue-row";
import { useShell } from "@/components/shell/app-shell";
import { Avatar, Empty, PointsMeter, Section, StatusIcon, StatusMeter } from "@/components/ui/pieces";

export default function ProjectOverviewPage() {
  const { base, issues, columns, activeSprint } = useProject();
  if (!issues.length) {
    return (
      <div className="page-body">
        <Empty title="This project has no issues yet" action={<Link className="btn btn-primary" href={`${base}/board`}>Open the board</Link>}>
          Add issues on the board. Progress and activity then appear here.
        </Empty>
      </div>
    );
  }
  const columnName = (id: number) => columns.find((c) => c.id === id)?.name;
  const attention = needsAttention(issues, columnName);
  return (
    <div className="page-body">
      <div className="wrap with-aside">
        <div>
          {activeSprint && <SprintSummary sprint={activeSprint} href={`${base}/sprints`} />}
          <Section title="All issues" note={plural(issues.length, "issue")}>
            <div className="mt-1 mb-2.5">
              <StatusMeter issues={issues} />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {columns.map((c) => (
                <span key={c.id} className="row gap-1.5">
                  <StatusIcon column={c.name} />
                  {columnLabel(c.name)} <b>{issues.filter((i) => i.columnId === c.id).length}</b>
                </span>
              ))}
            </div>
          </Section>
          <Section title="Needs attention" note={`${attention.length} overdue, blocked or unassigned`}>
            {attention.length ? (
              <div className="rows">
                {attention.slice(0, 8).map((i) => (
                  <IssueRow key={i.id} issue={i} column={columnName(i.columnId)} />
                ))}
              </div>
            ) : (
              <p className="text-muted">No issue is overdue, blocked or unassigned.</p>
            )}
          </Section>
        </div>
        <aside>
          <Workload />
          <RecentActivity />
        </aside>
      </div>
    </div>
  );
}

function SprintSummary({ sprint, href }: { sprint: SprintResponse; href: string }) {
  const { issues } = useProject();
  const open = issues.filter((i) => i.sprintId === sprint.id && isOpen(i)).length;
  const dates = sprint.startDate && sprint.endDate ? `${formatDay(sprint.startDate)} to ${formatDay(sprint.endDate)}, ` : "";
  return (
    <Section title={sprint.name} note={dates + sprintTimeLeft(sprint).text} action={<Link className="btn btn-sm" href={href}>Open sprint</Link>}>
      <p className="mt-0.5 mb-3.5 max-w-[62ch] text-base">{sprint.goal || "No goal set."}</p>
      <PointsMeter done={sprint.pointsDone} total={sprint.pointsTotal} />
      <p className="text-muted mt-1.5">
        {sprint.pointsDone} of {sprint.pointsTotal} points done. {plural(open, "issue")} still open.
      </p>
    </Section>
  );
}

function Workload() {
  const { orgId, projectId, base, issues } = useProject();
  const { data: members = [] } = useProjectMembers(orgId, projectId);
  const rows = members
    .map((member) => ({ member, open: issues.filter((i) => (i.assigneeId === member.userId || i.collaboratorIds.includes(member.userId)) && isOpen(i)) }))
    .sort((a, b) => b.open.length - a.open.length);
  return (
    <Section title="Workload" note="open issues">
      {rows.map(({ member, open }) => {
        const late = open.filter(isLate).length;
        return (
          <Link key={member.userId} className="row min-h-8" href={`${base}/issues?assignee=${member.userId}`}>
            <Avatar id={member.userId} name={member.userName} />
            <span className="flex-1 truncate">{member.userName}</span>
            {late > 0 && <span className="text-danger text-[12.5px]">{late} overdue</span>}
            <b className="w-5 text-right">{open.length}</b>
          </Link>
        );
      })}
    </Section>
  );
}

const VERBS: Record<ActivityResponse["type"], string> = {
  ISSUE_CREATED: "created",
  ISSUE_MOVED: "moved",
  ISSUE_ASSIGNED: "assigned",
  ISSUE_COMMENTED: "commented on",
  ISSUE_COMPLETED: "completed",
  ISSUE_REOPENED: "reopened",
};

/** The API stores "TO DO → IN REVIEW" for a move and "to Maya" for an assignment. */
function detail({ type, meta }: ActivityResponse) {
  if (!meta || (type !== "ISSUE_MOVED" && type !== "ISSUE_ASSIGNED")) return "";
  return ` to ${type === "ISSUE_MOVED" ? columnLabel(meta.split(" → ").at(-1)!) : meta.replace(/^to /, "")}`;
}

function RecentActivity() {
  const { orgId, projectId, issues } = useProject();
  const { data = [] } = useActivity(orgId, projectId);
  const { openIssue } = useShell();
  return (
    <Section title="Recent activity">
      {(data as ActivityResponse[]).map((a) => (
        <div key={a.id} className="activity">
          <Avatar id={a.actorId} name={a.actorName} />
          <p>
            <b>{a.actorName.split(" ")[0]}</b> {VERBS[a.type]}{" "}
            {issues.some((i) => i.id === a.issueId) ? (
              <button className="inline hover:underline" onClick={() => openIssue(a.issueId!)}>
                <b>{a.targetTitle}</b>
              </button>
            ) : (
              <b>{a.targetTitle ?? "an issue"}</b>
            )}
            {detail(a)}
          </p>
          <time dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString()}>{timeAgo(a.createdAt)}</time>
        </div>
      ))}
      {!data.length && <p className="text-muted">No activity yet.</p>}
    </Section>
  );
}
