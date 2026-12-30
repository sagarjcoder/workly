"use client";

import Link from "next/link";
import { isLate, isOpen, needsAttention } from "@/lib/issues";
import { plural } from "@/lib/format";
import { IssueRow } from "@/components/issues/issue-row";
import { FailedProjects } from "@/components/projects/failed-projects";
import { NoProjects } from "@/components/projects/no-projects";
import { ProjectTable } from "@/components/projects/project-table";
import { NewIssueButton, PageHeader } from "@/components/shell/page-header";
import { Avatar, Empty, ProjectCode, Section, StatusLegend } from "@/components/ui/pieces";
import { useColumnNames, useWorkspace } from "@/components/workspace";

export default function OverviewPage() {
  const { projects, issues, isLoading, error } = useWorkspace();
  const columnName = useColumnNames();
  const attention = needsAttention(issues, columnName);
  return (
    <>
      <PageHeader title="Overview" actions={<NewIssueButton />} />
      <div className="page-body">
        <FailedProjects />
        {isLoading || error || !projects.length ? (
          <NoProjects />
        ) : (
          <div className="wrap">
            <Section title="Projects" note={projects.length} action={<StatusLegend />}>
              <ProjectTable />
            </Section>
            <Section title="Needs attention" note={`${attention.length} overdue, blocked or unassigned`}>
              {attention.length ? (
                <div className="rows">
                  {attention.slice(0, 10).map((i) => (
                    <IssueRow key={i.id} issue={i} column={columnName(i.columnId)} showProject />
                  ))}
                </div>
              ) : (
                <Empty title="Nothing needs attention">No issue is overdue, blocked or unassigned.</Empty>
              )}
            </Section>
            <Section title="Workload" note="open issues for each person">
              <Workload />
            </Section>
          </div>
        )}
      </div>
    </>
  );
}

function Workload() {
  const { orgId, projects, members, issues } = useWorkspace();
  return (
    <div className="table-scroll">
      <table className="data-table workload">
        <thead>
          <tr>
            <th>Person</th>
            {projects.map((p) => (
              <th key={p.id}>
                <ProjectCode project={p} />
                <span className="sr-only">{p.name}</span>
              </th>
            ))}
            <th>Overdue</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const open = issues.filter((i) => (i.assigneeId === m.userId || i.collaboratorIds.includes(m.userId)) && isOpen(i));
            const late = open.filter(isLate).length;
            return (
              <tr key={m.userId}>
                <td>
                  <span className="row">
                    <Avatar id={m.userId} name={m.userName} />
                    <span className="truncate">{m.userName}</span>
                  </span>
                </td>
                {projects.map((p) => {
                  const count = open.filter((i) => i.projectId === p.id).length;
                  return (
                    <td key={p.id}>
                      {count ? (
                        <Link
                          href={`/app/orgs/${orgId}/projects/${p.id}/issues?assignee=${m.userId}`}
                          aria-label={`${plural(count, "open issue")} in ${p.name}`}
                          style={{ background: `color-mix(in oklab, var(--ring) ${Math.min(10 + count * 7, 60)}%, var(--background))` }}
                        >
                          {count}
                        </Link>
                      ) : (
                        <span className="text-faint">0</span>
                      )}
                    </td>
                  );
                })}
                <td className={late ? "text-danger" : "text-faint"}>{late}</td>
                <td className="font-semibold">{open.length}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
