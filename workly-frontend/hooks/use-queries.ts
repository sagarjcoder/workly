"use client";

import { useMutation, useQueries, useQuery, useQueryClient, type QueryKey, type UseQueryResult } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  activityApi,
  columnApi,
  commentApi,
  inviteApi,
  issueApi,
  labelApi,
  notificationApi,
  orgApi,
  projectApi,
  sprintApi,
  subtaskApi,
} from "@/lib/api";
import type { CreateIssueRequest } from "@/lib/types";

/** Runs a change, refreshes the affected queries, then reports the result. */
function useAction<Input, Output>(
  run: (input: Input) => Promise<Output>,
  affected: (input: Input) => QueryKey[],
  message?: string
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async (_, input) => {
      await Promise.all(affected(input).map((queryKey) => client.invalidateQueries({ queryKey })));
      if (message) toast(message);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });
}

type Id = number | null;
interface InOrg {
  orgId: number;
}
interface InProject extends InOrg {
  projectId: number;
}
interface InIssue extends InProject {
  issueId: number;
}

/* ---------- Organizations ---------- */

export const useOrganizations = () => useQuery({ queryKey: ["organizations"], queryFn: orgApi.list });

export const useOrgMembers = (orgId: Id) =>
  useQuery({ queryKey: ["orgMembers", orgId], queryFn: () => orgApi.getMembers(orgId!), enabled: !!orgId });

export const useCreateOrganization = () =>
  useAction((input: { name: string; demo: boolean }) => orgApi.create(input.name, input.demo), () => [["organizations"]], "Organization created");

export const useUpdateOrganization = () =>
  useAction((i: InOrg & { name: string }) => orgApi.update(i.orgId, { name: i.name }), () => [["organizations"]], "Changes saved");

export const useDeleteOrganization = () =>
  useAction((orgId: number) => orgApi.delete(orgId), () => [["organizations"], ["notifications"]], "Organization deleted");

/* ---------- Invitations ---------- */

export const useMyInvites = (enabled = true) =>
  useQuery({ queryKey: ["myInvites"], queryFn: inviteApi.myInvites, staleTime: 0, enabled });

export const useInvites = (orgId: Id) =>
  useQuery({ queryKey: ["invites", orgId], queryFn: () => inviteApi.list(orgId!), enabled: !!orgId });

export const useCreateInvite = () =>
  useAction((i: InOrg & { email: string; role: string }) => inviteApi.create(i.orgId, i.email, i.role), (i) => [["invites", i.orgId]]);

export const useRevokeInvite = () =>
  useAction((i: InOrg & { inviteId: number }) => inviteApi.revoke(i.inviteId), (i) => [["invites", i.orgId]], "Invite revoked");

export const useAcceptInvite = () =>
  useAction((token: string) => inviteApi.accept(token), () => [["myInvites"], ["organizations"]], "Invitation accepted");

export const useDeclineInvite = () =>
  useAction((token: string) => inviteApi.decline(token), () => [["myInvites"]], "Invitation declined");

/* ---------- Projects ---------- */

export const useProjects = (orgId: Id) =>
  useQuery({ queryKey: ["projects", orgId], queryFn: () => projectApi.list(orgId!), enabled: !!orgId });

export const useCreateProject = () =>
  useAction((i: InOrg & { name: string; template?: string }) => projectApi.create(i.orgId, i.name, i.template), (i) => [["projects", i.orgId]], "Project created");

export const useUpdateProject = () =>
  useAction((i: InProject & { name: string }) => projectApi.update(i.orgId, i.projectId, { name: i.name }), (i) => [["projects", i.orgId]], "Name saved");

export const useDeleteProject = () =>
  useAction((i: InProject) => projectApi.delete(i.orgId, i.projectId), (i) => [["projects", i.orgId], ["notifications"]], "Project deleted");

export const useProjectMembers = (orgId: Id, projectId: Id) =>
  useQuery({
    queryKey: ["projectMembers", orgId, projectId],
    queryFn: () => projectApi.getMembers(orgId!, projectId!),
    enabled: !!orgId && !!projectId,
  });

export const useAddProjectMember = () =>
  useAction(
    (i: InProject & { userId: number; role: string }) => projectApi.addMember(i.orgId, i.projectId, i.userId, i.role),
    (i) => [["projectMembers", i.orgId, i.projectId]],
    "Member added"
  );

export const useRemoveProjectMember = () =>
  useAction(
    (i: InProject & { userId: number }) => projectApi.removeMember(i.orgId, i.projectId, i.userId),
    (i) => [["projectMembers", i.orgId, i.projectId], ["issues", i.orgId, i.projectId], ["projects", i.orgId]],
    "Member removed"
  );

/* ---------- Columns, labels and sprints ---------- */

export const useColumns = (orgId: Id, projectId: Id) =>
  useQuery({
    queryKey: ["columns", orgId, projectId],
    queryFn: () => columnApi.list(orgId!, projectId!),
    enabled: !!orgId && !!projectId,
  });

const columnKeys = (i: InProject): QueryKey[] => [["columns", i.orgId, i.projectId]];

export const useCreateColumn = () =>
  useAction((i: InProject & { name: string }) => columnApi.create(i.orgId, i.projectId, i.name), columnKeys);

export const useRenameColumn = () =>
  useAction((i: InProject & { columnId: number; name: string }) => columnApi.update(i.orgId, i.projectId, i.columnId, { name: i.name }), columnKeys);

/** Saves the given left-to-right order. Only columns that changed place are sent. */
export const useReorderColumns = () =>
  useAction(async (i: InProject & { columns: { id: number; orderIndex: number }[] }) => {
    for (const [orderIndex, column] of i.columns.entries()) {
      if (column.orderIndex !== orderIndex) await columnApi.update(i.orgId, i.projectId, column.id, { orderIndex });
    }
  }, columnKeys);

export const useDeleteColumn = () =>
  useAction((i: InProject & { columnId: number }) => columnApi.delete(i.orgId, i.projectId, i.columnId), columnKeys, "Column deleted");

export const useLabels = (orgId: Id, projectId: Id) =>
  useQuery({
    queryKey: ["labels", orgId, projectId],
    queryFn: () => labelApi.list(orgId!, projectId!),
    enabled: !!orgId && !!projectId,
  });

const labelKeys = (i: InProject): QueryKey[] => [["labels", i.orgId, i.projectId], ["issues", i.orgId, i.projectId]];

export const useCreateLabel = () =>
  useAction((i: InProject & { name: string; color: string }) => labelApi.create(i.orgId, i.projectId, { name: i.name, color: i.color }), labelKeys);

export const useUpdateLabel = () =>
  useAction((i: InProject & { labelId: number; name?: string; color?: string }) => labelApi.update(i.orgId, i.projectId, i.labelId, { name: i.name, color: i.color }), labelKeys);

export const useDeleteLabel = () =>
  useAction((i: InProject & { labelId: number }) => labelApi.delete(i.orgId, i.projectId, i.labelId), labelKeys, "Label deleted");

export const useSprints = (orgId: Id, projectId: Id) =>
  useQuery({
    queryKey: ["sprints", orgId, projectId],
    queryFn: () => sprintApi.list(orgId!, projectId!),
    enabled: !!orgId && !!projectId,
  });

export interface SprintInput {
  name?: string;
  goal?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
}

const sprintKeys = (i: InProject): QueryKey[] => [["sprints", i.orgId, i.projectId]];

export const useCreateSprint = () =>
  useAction((i: InProject & { data: SprintInput & { name: string } }) => sprintApi.create(i.orgId, i.projectId, i.data), sprintKeys, "Sprint created");

export const useUpdateSprint = () =>
  useAction((i: InProject & { sprintId: number; data: SprintInput }) => sprintApi.update(i.orgId, i.projectId, i.sprintId, i.data), sprintKeys);

export const useDeleteSprint = () =>
  useAction(
    (i: InProject & { sprintId: number }) => sprintApi.delete(i.orgId, i.projectId, i.sprintId),
    (i) => [["sprints", i.orgId, i.projectId], ["issues", i.orgId, i.projectId]],
    "Sprint deleted"
  );

/* ---------- Issues. Edits and moves are in use-issue-actions.ts. ---------- */

export const useCreateIssue = () =>
  useAction(
    (i: InProject & { data: CreateIssueRequest }) => issueApi.create(i.orgId, i.projectId, i.data),
    (i) => [["issues", i.orgId, i.projectId], ["activity", i.orgId, i.projectId], ["sprints", i.orgId, i.projectId]]
  );

export const useSubtasks = (i: InIssue) =>
  useQuery({ queryKey: ["subtasks", i.orgId, i.projectId, i.issueId], queryFn: () => subtaskApi.list(i.orgId, i.projectId, i.issueId) });

const subtaskKeys = (i: InIssue): QueryKey[] => [["subtasks", i.orgId, i.projectId, i.issueId]];

export const useAddSubtask = () =>
  useAction((i: InIssue & { title: string }) => subtaskApi.add(i.orgId, i.projectId, i.issueId, i.title), subtaskKeys);

export const useUpdateSubtask = () =>
  useAction((i: InIssue & { subtaskId: number; done: boolean }) => subtaskApi.update(i.orgId, i.projectId, i.issueId, i.subtaskId, { done: i.done }), subtaskKeys);

export const useDeleteSubtask = () =>
  useAction((i: InIssue & { subtaskId: number }) => subtaskApi.delete(i.orgId, i.projectId, i.issueId, i.subtaskId), subtaskKeys);

export const useComments = (i: InIssue) =>
  useQuery({ queryKey: ["comments", i.orgId, i.projectId, i.issueId], queryFn: () => commentApi.list(i.orgId, i.projectId, i.issueId) });

export const useAddComment = () =>
  useAction(
    (i: InIssue & { body: string }) => commentApi.add(i.orgId, i.projectId, i.issueId, i.body),
    (i) => [["comments", i.orgId, i.projectId, i.issueId], ["activity", i.orgId, i.projectId]]
  );

export const useDeleteComment = () =>
  useAction(
    (i: InIssue & { commentId: number }) => commentApi.delete(i.orgId, i.projectId, i.issueId, i.commentId),
    (i) => [["comments", i.orgId, i.projectId, i.issueId]],
    "Comment deleted"
  );

export const useActivity = (orgId: number, projectId: number, limit = 10) =>
  useQuery({ queryKey: ["activity", orgId, projectId, limit], queryFn: () => activityApi.list(orgId, projectId, limit) });

/* ---------- The same data for every project in an organization ---------- */

/** An error matters only when there is nothing to show. A failed refresh keeps the data on screen. */
export const loadError = ({ data, error }: Pick<UseQueryResult, "data" | "error">) => (data === undefined ? error : null);

function combineLists<T>(results: UseQueryResult<T[]>[]) {
  return {
    items: results.flatMap((r) => r.data ?? []),
    lists: results.map((r) => r.data ?? []),
    isLoading: results.some((r) => r.isLoading),
    errors: results.map(loadError),
  };
}

const forProjects = <T>(name: string, orgId: Id, projectIds: number[], list: (orgId: number, projectId: number) => Promise<T[]>) =>
  projectIds.map((id) => ({ queryKey: [name, orgId, id], queryFn: () => list(orgId!, id) }));

export const useIssuesOf = (orgId: Id, projectIds: number[]) =>
  useQueries({ queries: forProjects("issues", orgId, projectIds, issueApi.list), combine: combineLists });

export const useColumnsOf = (orgId: Id, projectIds: number[]) =>
  useQueries({ queries: forProjects("columns", orgId, projectIds, columnApi.list), combine: combineLists });

export const useSprintsOf = (orgId: Id, projectIds: number[]) =>
  useQueries({ queries: forProjects("sprints", orgId, projectIds, sprintApi.list), combine: combineLists });

export const useProjectMembersOf = (orgId: Id, projectIds: number[]) =>
  useQueries({ queries: forProjects("projectMembers", orgId, projectIds, projectApi.getMembers), combine: combineLists });

/* ---------- Notifications ---------- */

export const useNotifications = (page: number, size: number) =>
  useQuery({ queryKey: ["notifications", page, size], queryFn: () => notificationApi.list(page, size), staleTime: 0 });

export const useUnreadCount = () =>
  useQuery({ queryKey: ["notifications", "unread"], queryFn: notificationApi.unreadCount, refetchInterval: 60_000 });

export const useMarkNotificationRead = () =>
  useAction((id: number) => notificationApi.markAsRead(id), () => [["notifications"]]);

export const useMarkAllNotificationsRead = () =>
  useAction(() => notificationApi.markAllAsRead(), () => [["notifications"]]);
