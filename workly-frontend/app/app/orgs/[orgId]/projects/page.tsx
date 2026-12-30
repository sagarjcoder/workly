"use client";

import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { useUrlState } from "@/hooks/use-url-state";
import { Plus } from "lucide-react";
import { FailedProjects } from "@/components/projects/failed-projects";
import { NoProjects } from "@/components/projects/no-projects";
import { ProjectTable } from "@/components/projects/project-table";
import { useShell } from "@/components/shell/app-shell";
import { PageHeader } from "@/components/shell/page-header";
import { StatusLegend } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export default function ProjectsPage() {
  const { projects, canManage, isLoading, error } = useWorkspace();
  const { newProject } = useShell();
  const [params, setParams] = useUrlState();
  return (
    <>
      <PageHeader
        title="All projects"
        actions={
          canManage && (
            <button className="btn btn-primary" onClick={newProject}>
              <Plus size={16} />
              New project
            </button>
          )
        }
      />
      <div className="page-body">
        <FailedProjects />
        {isLoading || error || !projects.length ? (
          <NoProjects />
        ) : (
          <div className="wrap grid gap-3.5">
            <ProjectTable />
            <StatusLegend />
          </div>
        )}
      </div>
      {canManage && params.get("create") === "true" && <NewProjectDialog onClose={() => setParams({ create: null })} />}
    </>
  );
}
