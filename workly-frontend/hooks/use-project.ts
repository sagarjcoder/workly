"use client";

import { useParams } from "next/navigation";
import { loadError, useColumns, useSprints } from "@/hooks/use-queries";
import type { ColumnResponse, SprintResponse } from "@/lib/types";
import { useWorkspace } from "@/components/workspace";

const noColumns: ColumnResponse[] = [];
const noSprints: SprintResponse[] = [];

/** The project in the URL, with the data that most of its views need. */
export function useProject() {
  const workspace = useWorkspace();
  const projectId = Number(useParams<{ projectId: string }>().projectId);
  const columns = useColumns(workspace.orgId, projectId);
  const sprints = useSprints(workspace.orgId, projectId);
  const sprintList = (sprints.data ?? noSprints) as SprintResponse[];
  return {
    orgId: workspace.orgId,
    projectId,
    base: `/app/orgs/${workspace.orgId}/projects/${projectId}`,
    project: workspace.projects.find((p) => p.id === projectId),
    issues: workspace.issues.filter((i) => i.projectId === projectId),
    columns: columns.data ?? noColumns,
    sprints: sprintList,
    activeSprint: sprintList.find((s) => s.status === "ACTIVE"),
    isLoading: workspace.isLoading || columns.isLoading || sprints.isLoading,
    error:
      workspace.error ??
      loadError(columns) ??
      loadError(sprints) ??
      (workspace.failedProjects.some((p) => p.id === projectId) ? new Error("The issues did not load.") : null),
  };
}
