"use client";

import Link from "next/link";
import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAcceptInvite, useDeclineInvite, useMyInvites } from "@/hooks/use-queries";
import { useAuth } from "@/lib/auth";
import { formatTimestamp } from "@/lib/format";
import { AuthPage, AuthTitle } from "@/components/public/auth-page";

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const { user, isAuthenticated, isLoading: checking } = useAuth();
  const { data: invites, isPending } = useMyInvites(isAuthenticated);
  const invite = invites?.find((i) => i.token === token);
  const accept = useAcceptInvite();
  const decline = useDeclineInvite();
  const busy = accept.isPending || decline.isPending;

  useEffect(() => {
    if (!checking && !isAuthenticated) router.replace(`/login?redirect=/invite/${token}`);
  }, [checking, isAuthenticated, router, token]);

  // Keep the buttons in place while an answer is sent and the list reloads.
  const answered = accept.isSuccess || decline.isSuccess;
  return (
    <AuthPage>
      <div>
        {checking || !isAuthenticated || isPending ? (
          <p className="text-muted" role="status">Loading the invitation</p>
        ) : invite && (invite.status === "PENDING" || busy || answered) ? (
          <>
            <AuthTitle title={`Join ${invite.orgName}`}>
              This invitation is for {user?.email}. You join as {invite.invitedRole === "MEMBER" ? "a member" : `an ${invite.invitedRole.toLowerCase()}`}.
            </AuthTitle>
            <div className="row">
              <button
                className="btn btn-lg btn-primary"
                disabled={busy || answered}
                onClick={() => accept.mutate(token, { onSuccess: () => router.push(`/app/orgs/${invite.orgId}`) })}
              >
                Accept invitation
              </button>
              <button className="btn btn-lg" disabled={busy || answered} onClick={() => decline.mutate(token, { onSuccess: () => router.push("/app") })}>
                Decline
              </button>
            </div>
            <p className="text-muted">This invitation expires on {formatTimestamp(invite.expiresAt)}.</p>
          </>
        ) : (
          <>
            <AuthTitle title={invite ? invite.orgName : "Invitation unavailable"}>
              {invite ? `This invitation is ${invite.status.toLowerCase()}.` : `No invitation for ${user?.email} matches this link. Log in with the invited email address.`}
            </AuthTitle>
            <Link className="btn btn-lg" href="/app/invites">See my invitations</Link>
          </>
        )}
      </div>
    </AuthPage>
  );
}
