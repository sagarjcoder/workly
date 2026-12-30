"use client";

import { useRouter } from "next/navigation";
import { useAcceptInvite, useDeclineInvite, useMyInvites } from "@/hooks/use-queries";
import { formatTimestamp, sentence } from "@/lib/format";
import { InboxHeader } from "@/components/people/inbox-header";
import { useConfirm } from "@/components/ui/modal";
import { Empty, Loading } from "@/components/ui/pieces";

export default function MyInvitationsPage() {
  const router = useRouter();
  const { data, isLoading, error } = useMyInvites();
  const invites = data ?? [];
  const accept = useAcceptInvite();
  const decline = useDeclineInvite();
  const confirm = useConfirm();
  const busy = accept.isPending || decline.isPending;

  return (
    <>
      <InboxHeader />
      <div className="page-body">
        <div className="max-w-[720px]">
          {isLoading ? (
            <Loading rows={3} />
          ) : error && !data ? (
            <Empty title="Workly could not load your invitations">{error.message}</Empty>
          ) : !invites.length ? (
            <Empty title="No invitations">Invitations to other organizations appear here.</Empty>
          ) : (
            <div className="rows">
              {invites.map((i) => (
                <div key={i.id} className="plain-row flex-wrap">
                  <span className="flex-1 basis-60">
                    <span className="block font-semibold">{i.orgName}</span>
                    <span className="text-muted">
                      Invited as {i.invitedRole === "MEMBER" ? "a member" : `an ${i.invitedRole.toLowerCase()}`}.
                      {i.status === "PENDING" && ` Expires ${formatTimestamp(i.expiresAt)}.`}
                    </span>
                  </span>
                  {i.status === "PENDING" ? (
                    <span className="row">
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          confirm({
                            title: "Decline invitation?",
                            text: `To join ${i.orgName} later, you need a new invitation.`,
                            action: "Decline invitation",
                            danger: true,
                            onConfirm: () => decline.mutate(i.token),
                          })
                        }
                      >
                        Decline
                      </button>
                      <button
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() => accept.mutate(i.token, { onSuccess: () => router.push(`/app/orgs/${i.orgId}`) })}
                      >
                        Accept
                      </button>
                    </span>
                  ) : (
                    <span className="tag">{sentence(i.status)}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
