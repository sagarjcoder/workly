"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useProjectMembersOf } from "@/hooks/use-queries";
import { formatTimestamp } from "@/lib/format";
import { InviteDialog } from "@/components/people/invite-dialog";
import { PeopleHeader } from "@/components/people/people-header";
import { Loading, Person, ProjectCode, RoleTag } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export default function MembersPage() {
  const { orgId, members, projects, userId, canManage, isLoading } = useWorkspace();
  const { lists } = useProjectMembersOf(orgId, projects.map((p) => p.id));
  const [inviting, setInviting] = useState(false);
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </>
  );
}
