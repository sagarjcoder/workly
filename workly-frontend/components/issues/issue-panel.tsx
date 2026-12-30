"use client";

import Link from "next/link";
import { ChevronDown, ChevronUp, Maximize2, X } from "lucide-react";
import { issueKey } from "@/lib/issues";
import { stepIssue, useShell } from "@/components/shell/app-shell";
import { IssueBody, IssueFacts, IssueProperties, IssueTitle } from "@/components/issues/issue-detail";
import { Empty, Loading, ProjectCode } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export function IssuePanel() {
  const { orgId, issues, projects, isLoading } = useWorkspace();
  const shell = useShell();
  const issue = issues.find((i) => i.id === shell.openIssueId);
  const project = projects.find((p) => p.id === issue?.projectId);

  return (
    <aside className="panel" aria-label={`Issue ${issueKey(shell.openIssueId)}`}>
      <div className="panel-head">
        <span className="row flex-1">
          {project && <ProjectCode project={project} />}
          <span className="text-muted">{issueKey(shell.openIssueId)}</span>
        </span>
        <button className="icon-btn" title="Previous issue (K)" aria-label="Previous issue" onClick={() => stepIssue(shell, -1)}>
          <ChevronUp size={16} />
        </button>
        <button className="icon-btn" title="Next issue (J)" aria-label="Next issue" onClick={() => stepIssue(shell, 1)}>
          <ChevronDown size={16} />
        </button>
        {issue && (
          <Link
            className="icon-btn"
            title="Open full page"
            aria-label="Open full page"
            href={`/app/orgs/${orgId}/projects/${issue.projectId}/issues/${issue.id}`}
          >
            <Maximize2 size={16} />
          </Link>
        )}
        <button className="icon-btn" title="Close (Esc)" aria-label="Close issue" onClick={shell.closeIssue}>
          <X size={16} />
        </button>
      </div>
      <div className="panel-body" key={shell.openIssueId}>
        {issue ? (
          <>
            <IssueTitle issue={issue} />
            <IssueProperties issue={issue} />
            <IssueBody issue={issue} />
            <IssueFacts issue={issue} />
          </>
        ) : isLoading ? (
          <Loading />
        ) : (
          <Empty title="Issue not found">It is in another project, or it was deleted.</Empty>
        )}
      </div>
    </aside>
  );
}
