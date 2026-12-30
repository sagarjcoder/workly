"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useProject } from "@/hooks/use-project";
import { useUrlState } from "@/hooks/use-url-state";
import { sprintTimeLeft } from "@/lib/issues";
import { NewIssueButton, PageHeader } from "@/components/shell/page-header";
import { Empty, Loading, PointsMeter, ProjectCode } from "@/components/ui/pieces";

export default function ProjectLayout({ children }: { children: ReactNode }) {
  const { orgId, projectId, base, project, activeSprint, isLoading, error } = useProject();
  const [params] = useUrlState();

  if (!project || error) {
    return (
      <>
        <PageHeader title={isLoading ? "Loading" : error ? "Project" : "Project not found"} />
        <div className="page-body">
          {isLoading ? (
            <Loading />
          ) : error ? (
            <Empty title="Workly could not load this project" action={<button className="btn" onClick={() => window.location.reload()}>Try again</button>}>
              {error.message}
            </Empty>
          ) : (
            <Empty title="You cannot open this project" action={<Link className="btn" href={`/app/orgs/${orgId}/projects`}>See your projects</Link>}>
              It was deleted, or you are not a member.
            </Empty>
          )}
        </div>
      </>
    );
  }

  // Board, list and sprints share one set of filters.
  const shared = new URLSearchParams(params);
  shared.delete("issue");
  const query = shared.size ? `?${shared.toString().replaceAll("%2C", ",")}` : "";
  const left = activeSprint && sprintTimeLeft(activeSprint);

  return (
    <>
      <PageHeader
        title={
          <>
            <ProjectCode project={project} />
            <h1 className="truncate">{project.name}</h1>
          </>
        }
        actions={
          <>
            {activeSprint && left && (
              <Link className="row text-muted hide-narrow mr-2" href={`${base}/sprints${query}`}>
                <span className="truncate">
                  {activeSprint.name}, <span className={left.late ? "text-danger" : ""}>{left.text}</span>
                </span>
                <span className="w-[90px]">
                  <PointsMeter done={activeSprint.pointsDone} total={activeSprint.pointsTotal} />
                </span>
              </Link>
            )}
            <NewIssueButton />
          </>
        }
        tabs={[
          { href: base, label: "Overview" },
          { href: `${base}/board${query}`, label: "Board" },
          { href: `${base}/issues${query}`, label: "List" },
          { href: `${base}/sprints${query}`, label: "Sprints" },
          { href: `${base}/plan${query}`, label: "Plan" },
          { href: `${base}/reports${query}`, label: "Reports" },
          { href: `${base}/members`, label: "Members" },
          { href: `${base}/settings`, label: "Settings" },
        ]}
      />
      {isLoading ? (
        <div className="page-body">
          <Loading />
        </div>
      ) : (
        // A new project starts with fresh local state, such as selected rows.
        <div key={projectId} className="contents">
          {children}
        </div>
      )}
    </>
  );
}
