"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useAddProjectMember, useProjectMembers, useRemoveProjectMember } from "@/hooks/use-queries";
import { useProject } from "@/hooks/use-project";
import { plural } from "@/lib/format";
import { isOpen } from "@/lib/issues";
import { Modal, ModalActions, useConfirm } from "@/components/ui/modal";
import { Loading, Person, RoleTag } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export default function ProjectMembersPage() {
  const { orgId, projectId, issues } = useProject();
  const { userId, canManage } = useWorkspace();
  const { data: members = [], isLoading } = useProjectMembers(orgId, projectId);
  const remove = useRemoveProjectMember();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const lastAdmin = members.filter((m) => m.role === "ADMIN").length === 1;

  return (
    <div className="page-body">
      <div className="max-w-[860px]">
        <div className="row mb-2 min-h-8 flex-wrap">
          <span className="text-muted">Only project members can see this board and its issues.</span>
          <span className="flex-1" />
          {canManage && (
            <button className="btn" onClick={() => setAdding(true)}>
              <Plus size={16} />
              Add member
            </button>
          )}
        </div>
        {isLoading ? (
          <Loading rows={3} />
        ) : (
          <div className="table-scroll">
            <table className="data-table min-w-[460px]">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Project role</th>
                  <th className="num">Open issues</th>
                  {canManage && <th />}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const assigned = issues.filter((i) => (i.assigneeId === m.userId || i.collaboratorIds.includes(m.userId)));
                  const only = lastAdmin && m.role === "ADMIN";
                  return (
                    <tr key={m.userId}>
                      <td><Person id={m.userId} name={m.userName} email={m.userEmail} you={m.userId === userId} /></td>
                      <td><RoleTag role={m.role} /></td>
                      <td className="num">{assigned.filter(isOpen).length}</td>
                      {canManage && (
                        <td className="num">
                          <button
                            className="btn btn-sm btn-ghost btn-danger"
                            aria-label={`Remove ${m.userName}`}
                            disabled={only}
                            title={only ? "A project needs at least one admin" : undefined}
                            onClick={() =>
                              confirm({
                                title: "Remove member from project?",
                                text: `${m.userId === userId ? "You lose" : `${m.userName} loses`} access to this board. ${plural(assigned.length, "assigned issue")} in this project will have no assignee.`,
                                action: "Remove member",
                                danger: true,
                                onConfirm: () => remove.mutate({ orgId, projectId, userId: m.userId }),
                              })
                            }
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && <AddMember taken={members.map((m) => m.userId)} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddMember({ taken, onClose }: { taken: number[]; onClose: () => void }) {
  const { orgId, projectId } = useProject();
  const { members } = useWorkspace();
  const add = useAddProjectMember();
  const available = members.filter((m) => !taken.includes(m.userId));
  const [userId, setUserId] = useState(available[0]?.userId ?? 0);
  const [role, setRole] = useState("MEMBER");
  return (
    <Modal
      title="Add member to project"
      onClose={onClose}
      onSubmit={() => userId && add.mutate({ orgId, projectId, userId, role }, { onSuccess: onClose })}
      footer={
        available.length ? (
          <ModalActions submit="Add member" busy={add.isPending} onCancel={onClose} />
        ) : (
          <button type="button" className="btn" onClick={onClose}>Close</button>
        )
      }
    >
      {available.length ? (
        <>
          <label className="field">
            <span>Member</span>
            <select className="input" value={userId} onChange={(e) => setUserId(Number(e.target.value))}>
              {available.map((m) => (
                <option key={m.userId} value={m.userId}>{m.userName} ({m.userEmail})</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Project role</span>
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="MEMBER">Member</option>
              <option value="ADMIN">Admin</option>
            </select>
          </label>
        </>
      ) : (
        <p>Everyone in this organization is already in the project. To add someone new, invite them on the People page.</p>
      )}
    </Modal>
  );
}
