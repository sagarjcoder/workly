"use client";

import Link from "next/link";
import { useSprintsOf } from "@/hooks/use-queries";
import { isLate, isOpen, sprintTimeLeft } from "@/lib/issues";
import type { SprintResponse } from "@/lib/types";
import { ProjectCode, StatusMeter } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export function ProjectTable() {
  const { orgId, projects, issues } = useWorkspace();
  const { items: sprints } = useSprintsOf(orgId, projects.map((p) => p.id));
  return (
    <div className="table-scroll">
      <table className="data-table min-w-[620px]">
        <thead>
          <tr>
            <th>Project</th>
            <th className="w-[26%]">Progress</th>
            <th className="num">Open</th>
            <th className="num">Overdue</th>
            <th>Active sprint</th>
          </tr>
        </thead>
        <tbody>
          {projects.map((project) => {
            const own = issues.filter((i) => i.projectId === project.id);
            const open = own.filter(isOpen).length;
            const late = own.filter(isLate).length;
            const sprint = (sprints as SprintResponse[]).find((s) => s.projectId === project.id && s.status === "ACTIVE");
            const left = sprint && sprintTimeLeft(sprint);
            return (
              <tr key={project.id}>
                <td>
                  <Link className="row font-medium" href={`/app/orgs/${orgId}/projects/${project.id}`}>
                    <ProjectCode project={project} />
                    <span className="hover:underline">{project.name}</span>
                  </Link>
                </td>
                <td>
                  <div className="grid grid-cols-[1fr_38px] items-center gap-2">
                    <StatusMeter issues={own} />
                    <span className="num">{own.length ? Math.round(((own.length - open) / own.length) * 100) : 0}%</span>
                  </div>
                </td>
                <td className="num">{open}</td>
                <td className={`num ${late ? "text-danger" : "text-faint"}`}>{late}</td>
                <td>
                  {sprint && left ? (
                    <>
                      {sprint.name} <span className={left.late ? "text-danger" : "text-muted"}>{left.text}</span>
                    </>
                  ) : (
                    <span className="text-faint">None</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
