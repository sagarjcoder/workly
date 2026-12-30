"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api";
import { useConfirm } from "@/components/ui/modal";
import { useMenu, MenuItem } from "@/components/ui/menu";
import { useProjectMembersOf } from "@/hooks/use-queries";
import { formatTimestamp } from "@/lib/format";
import { InviteDialog } from "@/components/people/invite-dialog";
import { PeopleHeader } from "@/components/people/people-header";
import { Loading, Person, ProjectCode, RoleTag } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export default function MembersPage() {
  const { orgId, members, projects, userId, canManage, isOwner, isLoading } = useWorkspace();
  const { lists } = useProjectMembersOf(orgId, projects.map((p) => p.id));
  const [inviting, setInviting] = useState(false);
  const client = useQueryClient();
  const confirm = useConfirm();
  const menu = useMenu();
  const log = useQuery({
    queryKey: ["accessLog", orgId],
    enabled: canManage,
    queryFn: () => apiRequest<{ id: number; action: string; member: string; actor: string; createdAt: string }[]>(`/orgs/${orgId}/access-log`),
  });
  const change = useMutation({
    mutationFn: ({ id, role }: { id: number; role: string }) =>
      apiRequest(`/orgs/${orgId}/members/${id}`, role === "remove"
        ? { method: "DELETE" }
        : { method: "PUT", body: JSON.stringify({ role }) }),
    onSuccess: () => {
      toast("Access updated");
      for (const name of ["orgMembers", "projects", "projectMembers", "issues", "accessLog"]) {
        client.invalidateQueries({ queryKey: [name, orgId] });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const ask = (id: number, name: string, role: string, action: string) =>
    confirm({
      title: `${action} · ${name}`, action, danger: role === "remove",
      text: role === "remove" ? "This removes workspace and project access and clears assignments. You take over projects that would lose their last admin."
        : role === "OWNER" ? "You will become an administrator. The new owner can manage this workspace and its members."
        : `This changes workspace access for ${name}.`,
      onConfirm: () => change.mutate({ id, role }),
    });
  return (
    <>
      <PeopleHeader
        actions={
          canManage && (
            <button className="btn btn-primary" onClick={() => setInviting(true)}>
              <Plus size={16} />
              Invite
            </button>
          )
        }
      />
      <div className="page-body">
        <div className="wrap table-scroll">
          {isLoading && !members.length ? (
            <Loading />
          ) : (
            <table className="data-table min-w-[520px]">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Projects</th>
                  <th>Joined</th>
                  {canManage && <th>Access</th>}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const own = projects.filter((_, index) => lists[index]?.some((member) => member.userId === m.userId));
                  return (
                    <tr key={m.userId}>
                      <td><Person id={m.userId} name={m.userName} email={m.userEmail} you={m.userId === userId} /></td>
                      <td><RoleTag role={m.role} /></td>
                      <td>
                        <span className="flex flex-wrap gap-1">
                          {own.map((p) => (
                            <span key={p.id}>
                              <ProjectCode project={p} />
                              <span className="sr-only">{p.name}</span>
                            </span>
                          ))}
                          {!own.length && <span className="text-faint">None</span>}
                        </span>
                      </td>
                      <td className="text-muted">{formatTimestamp(m.createdAt, { month: "short", day: "numeric", year: "numeric" })}</td>
                      {canManage && (
                        <td>
                          {m.userId !== userId && m.role !== "OWNER" && (isOwner || m.role === "MEMBER") && (
                            <button className="btn btn-sm" disabled={change.isPending} aria-label={`Manage ${m.userName}`}
                              onClick={e => menu(e.currentTarget, <>
                                {isOwner && (m.role === "ADMIN"
                                  ? <MenuItem onSelect={() => ask(m.userId, m.userName, "MEMBER", "Make member")}>Make member</MenuItem>
                                  : <MenuItem onSelect={() => ask(m.userId, m.userName, "ADMIN", "Make admin")}>Make admin</MenuItem>)}
                                {isOwner && <MenuItem onSelect={() => ask(m.userId, m.userName, "OWNER", "Transfer ownership")}>Transfer ownership</MenuItem>}
                                <MenuItem danger onSelect={() => ask(m.userId, m.userName, "remove", "Remove member")}>Remove member</MenuItem>
                              </>)}>Manage</button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {canManage && !!log.data?.length && (
          <details className="wrap mt-6">
            <summary className="cursor-pointer font-medium">Recent access changes</summary>
            {log.data.map(row => (
              <p key={row.id} className="text-muted py-2">
                {formatTimestamp(row.createdAt)} · {row.actor} · {row.member} · {row.action.toLowerCase()}
              </p>
            ))}
          </details>
        )}
      </div>
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </>
  );
}
