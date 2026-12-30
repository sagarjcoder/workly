"use client";

import { useWorkspace } from "@/components/workspace";

/** Says which projects are missing from a page that mixes projects. */
export function FailedProjects() {
  const { failedProjects } = useWorkspace();
  if (!failedProjects.length) return null;
  return (
    <p role="alert" className="row mb-4 flex-wrap rounded-md bg-[var(--amber-soft)] px-3 py-2">
      <span className="flex-1">Workly could not load the issues in {failedProjects.map((p) => p.name).join(", ")}.</span>
      <button className="btn btn-sm" onClick={() => window.location.reload()}>Try again</button>
    </p>
  );
}
