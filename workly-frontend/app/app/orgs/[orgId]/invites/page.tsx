"use client";

import { useUrlState } from "@/hooks/use-url-state";
import { Plus } from "lucide-react";
import { useInvites, useRevokeInvite } from "@/hooks/use-queries";
import { formatTimestamp, sentence } from "@/lib/format";
import { InviteDialog } from "@/components/people/invite-dialog";
import { PeopleHeader } from "@/components/people/people-header";
import { useConfirm } from "@/components/ui/modal";
import { Empty, Loading, RoleTag } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

const TAGS: Record<string, string> = { PENDING: "tag-accent", ACCEPTED: "tag-success" };

export default function InvitesPage() {
  const { orgId, canManage, isLoading: loadingOrg } = useWorkspace();
  const { data: invites = [], isLoading } = useInvites(canManage ? orgId : null);
  const revoke = useRevokeInvite();
  const confirm = useConfirm();
  const [params, setParams] = useUrlState();

  return (
    <>
      <PeopleHeader
        actions={
          canManage && (
            <button className="btn btn-primary" onClick={() => setParams({ create: "true" })}>
              <Plus size={16} />
              Invite
            </button>
          )
        }
      />
      <div className="page-body">
        <div className="wrap table-scroll">
          {isLoading || loadingOrg ? (
            <Loading />
          ) : !canManage ? (
            <Empty title="Only administrators see invites">Ask an owner or admin of this organization to invite someone.</Empty>
          ) : !invites.length ? (
            <Empty title="No invites sent">Invite someone by email. You then share the invite link with them.</Empty>
          ) : (
            <table className="data-table min-w-[560px]">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Expires</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invites.map((invite) => (
                  <tr key={invite.id}>
                    <td className="font-medium">{invite.invitedEmail}</td>
                    <td><RoleTag role={invite.invitedRole} /></td>
                    <td><span className={`tag ${TAGS[invite.status] ?? ""}`}>{sentence(invite.status)}</span></td>
                    <td className="text-muted">{invite.status === "PENDING" && formatTimestamp(invite.expiresAt)}</td>
                    <td className="num">
                      {invite.status === "PENDING" && (
                        <button
                          className="btn btn-sm btn-ghost btn-danger"
                          onClick={() =>
                            confirm({
                              title: "Revoke invite?",
                              text: `The link for ${invite.invitedEmail} stops working. You can invite this person again later.`,
                              action: "Revoke invite",
                              danger: true,
                              onConfirm: () => revoke.mutate({ inviteId: invite.id, orgId }),
                            })
                          }
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {canManage && params.get("create") === "true" && <InviteDialog onClose={() => setParams({ create: null })} />}
    </>
  );
}
