"use client";

import { use } from "react";
import { useRouter } from "next/navigation";
import { AppTopbar } from "@/components/app-shell/app-topbar";
import { IssueDetailPanel } from "@/components/app-shell/issue-detail-modal";

export default function IssuePage({ params }: {
  params: Promise<{ orgId: string; projectId: string; issueId: string }>;
}) {
  const { orgId, projectId, issueId } = use(params);
  const router = useRouter();
  const list = `/app/orgs/${orgId}/projects/${projectId}/issues`;

  return (
    <>
      <AppTopbar breadcrumbs={[{ label: "Issues", href: list }, { label: `WRK-${issueId}` }]} />
      <IssueDetailPanel
        key={issueId}
        open
        orgId={Number(orgId)}
        projectId={Number(projectId)}
        issueId={Number(issueId)}
        onOpenChange={(open) => { if (!open) router.replace(list); }}
      />
    </>
  );
}
