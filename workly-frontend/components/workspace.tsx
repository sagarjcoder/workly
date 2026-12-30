"use client";

import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hasPendingWrites } from "@/hooks/use-issue-actions";
import { apiRequest } from "@/lib/api";
import { useParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { loadError, useColumnsOf, useIssuesOf, useOrganizations, useOrgMembers, useProjects } from "@/hooks/use-queries";
import type { IssueResponse, OrganizationResponse, OrgMemberResponse, ProjectResponse } from "@/lib/types";

const LAST_ORG = "workly-org";
const none: never[] = [];

interface Workspace {
  /** 0 while there is no organization. */
  orgId: number;
  org?: OrganizationResponse;
  orgs: OrganizationResponse[];
  /** Only projects that the user belongs to. */
  projects: ProjectResponse[];
  members: OrgMemberResponse[];
  /** Issues of all those projects. */
  issues: IssueResponse[];
  userId: number;
  isOwner: boolean;
  /** Owners and admins create projects and manage people. */
  canManage: boolean;
  isLoading: boolean;
  error: Error | null;
  /** Projects whose issues did not load. The other projects stay usable. */
  failedProjects: ProjectResponse[];
  memberName: (userId: number | null) => string | undefined;
}

const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace must be used within WorkspaceProvider");
  return workspace;
}

type Changes = { projects: { id: number; revision: number }[]; members: { id: number; role: string }[]; unread: number };

function useWorkspaceChanges(orgId: number) {
  const client = useQueryClient();
  useQuery({
    queryKey: ["changes", orgId],
    enabled: !!orgId,
    refetchInterval: 5000,
    queryFn: async ({ signal }) => {
      const next = await apiRequest<Changes>(`/user/changes?orgId=${orgId}`, { signal });
      const last = client.getQueryData<Changes>(["changes", orgId]);
      if (signal.aborted || !last) return next;
      if (hasPendingWrites(orgId)) return last;
      const invalidate = (queryKey: unknown[]) => void client.invalidateQueries({ queryKey });
      if (last.unread !== next.unread) invalidate(["notifications"]);
      if (JSON.stringify(last.members) !== JSON.stringify(next.members)) {
        invalidate(["organizations"]);
        invalidate(["orgMembers", orgId]);
        invalidate(["accessLog", orgId]);
      }
      if (last.projects.map((p) => p.id).join() !== next.projects.map((p) => p.id).join()) {
        invalidate(["projects", orgId]);
      }
      for (const project of next.projects) {
        const prev = last.projects.find((p) => p.id === project.id);
        if (prev && prev.revision !== project.revision) {
          for (const key of ["planning", "links", "columns", "issues", "sprints", "labels", "projectMembers", "files", "hours", "archived", "comments", "subtasks", "activity"]) {
            invalidate([key, orgId, project.id]);
          }
        }
      }
      return next;
    },
  });
}

/** Inbox and Profile have no organization in the URL, so they keep the last one that was open. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { orgId: param } = useParams<{ orgId?: string }>();
  const { userId } = useAuth();
  const orgList = useOrganizations();
  const orgs = (orgList.data ?? none) as OrganizationResponse[];
  const wanted = Number(param ?? localStorage.getItem(LAST_ORG));
  const org = orgs.find((o) => o.id === wanted) ?? (param ? undefined : orgs[0]);
  const orgId = org?.id ?? 0;

  useEffect(() => {
    if (orgId) localStorage.setItem(LAST_ORG, String(orgId));
  }, [orgId]);

  useWorkspaceChanges(orgId);
  const projectList = useProjects(orgId);
  const memberList = useOrgMembers(orgId);
  const projects = (projectList.data ?? none) as ProjectResponse[];
  const members = (memberList.data ?? none) as OrgMemberResponse[];
  const issueLists = useIssuesOf(orgId, projects.map((p) => p.id));

  const isLoading = orgList.isLoading || projectList.isLoading || memberList.isLoading || issueLists.isLoading;
  const error = loadError(orgList) ?? loadError(projectList) ?? loadError(memberList);
  const { items: issues, errors: issueErrors } = issueLists;

  const value = useMemo<Workspace>(() => {
    const names = new Map(members.map((m) => [m.userId, m.userName]));
    const role = members.find((m) => m.userId === userId)?.role;
    return {
      orgId,
      org,
      orgs,
      projects,
      members,
      issues,
      userId: userId ?? 0,
      isOwner: role === "OWNER",
      canManage: role === "OWNER" || role === "ADMIN",
      isLoading,
      error,
      failedProjects: projects.filter((_, index) => issueErrors[index]),
      memberName: (id) => (id === null ? undefined : names.get(id) ?? "Former member"),
    };
  }, [orgId, org, orgs, projects, members, issues, userId, isLoading, error, issueErrors]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

/** Column names for every project, for views that mix projects. */
export function useColumnNames() {
  const { orgId, projects } = useWorkspace();
  const { items } = useColumnsOf(orgId, projects.map((p) => p.id));
  return useMemo(() => {
    const names = new Map(items.map((c) => [c.id, c.name]));
    return (id: number) => names.get(id);
  }, [items]);
}
