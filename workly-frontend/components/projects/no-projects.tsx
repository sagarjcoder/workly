"use client";

import { Plus } from "lucide-react";
import { useShell } from "@/components/shell/app-shell";
import { Empty, Loading } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

/** What a page shows before its data is ready: an error, loading, or a first step. */
export function NoProjects() {
  const { isLoading, error, canManage } = useWorkspace();
  const { newProject } = useShell();
  if (error) {
    return (
      <Empty title="Workly could not load your projects" action={<button className="btn" onClick={() => window.location.reload()}>Try again</button>}>
        {error.message}
      </Empty>
    );
  }
  if (isLoading) return <Loading />;
  if (!canManage) {
    return <Empty title="You are not in a project yet">Ask an administrator of this organization to add you to one.</Empty>;
  }
  return (
    <Empty
      title="No projects yet"
      action={
        <button className="btn btn-primary" onClick={newProject}>
          <Plus size={16} />
          Create a project
        </button>
      }
    >
      A project holds a board, a list of issues and sprints.
    </Empty>
  );
}
