"use client";

import { useAuth } from "@/lib/auth";
import { useOrgMembers } from "./use-queries";

export function useOrgAccess(orgId: number | null) {
  const { userId } = useAuth();
  const { data, isLoading } = useOrgMembers(orgId);
  const role = data?.find((m) => m.userId === userId)?.role;
  return { isLoading, isOwner: role === "OWNER", canManage: role === "ADMIN" || role === "OWNER" };
}
