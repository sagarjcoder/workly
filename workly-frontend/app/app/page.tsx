"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWorkspace } from "@/components/workspace";

/** Sends people to the organization that they used last. */
export default function AppHome() {
  const { orgId, isLoading, error } = useWorkspace();
  const router = useRouter();
  useEffect(() => {
    if (orgId) router.replace(`/app/orgs/${orgId}`);
    else if (!isLoading && !error) router.replace("/app/orgs");
  }, [orgId, isLoading, error, router]);
  return <p className="text-muted p-6" role="status">{error ? error.message : "Loading Workly"}</p>;
}
