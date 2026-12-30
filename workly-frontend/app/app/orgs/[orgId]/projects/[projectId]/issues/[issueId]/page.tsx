"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { useProject } from "@/hooks/use-project";
import { issueKey } from "@/lib/issues";
import { IssueBody, IssueFacts, IssueProperties, IssueTitle } from "@/components/issues/issue-detail";
import { PageHeader } from "@/components/shell/page-header";
import { Empty, Loading, ProjectCode } from "@/components/ui/pieces";

export default function IssuePage() {
  const id = Number(useParams<{ issueId: string }>().issueId);
  const { project, base, issues, isLoading, error } = useProject();
  const issue = issues.find((i) => i.id === id);
  const copy = () => {
    const blocked = () => toast.error("Your browser blocked the clipboard. Copy the address instead.");
    if (navigator.clipboard) navigator.clipboard.writeText(window.location.href).then(() => toast("Link copied"), blocked);
    else blocked();
  };

  if (!project || !issue) {
    return (
      <>
        <PageHeader title={isLoading ? "Loading" : error ? "Issue" : "Issue not found"} />
        <div className="page-body">
          {isLoading ? <Loading /> : error ? <Empty title="Workly could not load this issue">{error.message}</Empty> : <Empty title="You cannot open this issue">It was deleted, or you are not a member of its project.</Empty>}
        </div>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title={
          <>
            <Link className="row" href={`${base}/board`}>
              <ProjectCode project={project} />
              <span className="hide-narrow truncate font-medium">{project.name}</span>
            </Link>
            <span className="text-faint">/</span>
            <span className="text-muted">{issueKey(id)}</span>
          </>
        }
        actions={
          <button className="btn" aria-label="Copy link" onClick={copy}>
            <Link2 size={16} />
            <span className="hide-narrow">Copy link</span>
          </button>
        }
      />
      <div className="page-body">
        <div className="issue-page">
          <div className="px-2">
            <IssueTitle issue={issue} />
            <div className="h-2.5" />
            <IssueBody issue={issue} />
          </div>
          <div>
            <IssueProperties issue={issue} />
            <IssueFacts issue={issue} />
          </div>
        </div>
      </div>
    </>
  );
}
