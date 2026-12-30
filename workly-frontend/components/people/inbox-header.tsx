"use client";

import type { ReactNode } from "react";
import { useMyInvites } from "@/hooks/use-queries";
import { PageHeader } from "@/components/shell/page-header";

export function InboxHeader({ actions }: { actions?: ReactNode }) {
  const { data = [] } = useMyInvites();
  const pending = data.filter((i) => i.status === "PENDING").length;
  return (
    <PageHeader
      title="Inbox"
      actions={actions}
      tabs={[
        { href: "/app/inbox", label: "Notifications" },
        { href: "/app/invites", label: `Invitations${pending ? ` (${pending})` : ""}` },
      ]}
    />
  );
}
