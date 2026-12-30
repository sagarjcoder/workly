"use client";

import type { ReactNode } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { useWorkspace } from "@/components/workspace";

export function PeopleHeader({ actions }: { actions?: ReactNode }) {
  const { orgId, canManage } = useWorkspace();
  const tabs = [{ href: `/app/orgs/${orgId}/members`, label: "Members" }];
  if (canManage) tabs.push({ href: `/app/orgs/${orgId}/invites`, label: "Invites sent" });
  return <PageHeader title="People" actions={actions} tabs={tabs} />;
}
