"use client";

import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { useUrlState } from "@/hooks/use-url-state";
import type { IssueResponse } from "@/lib/types";
import { CommandPalette } from "@/components/shell/command-palette";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { NewIssueDialog } from "@/components/issues/new-issue-dialog";
import { IssuePanel } from "@/components/issues/issue-panel";
import { PageHeader } from "@/components/shell/page-header";
import { Sidebar } from "@/components/shell/sidebar";
import { MenuProvider } from "@/components/ui/menu";
import { ConfirmProvider, Modal } from "@/components/ui/modal";
import { Empty } from "@/components/ui/pieces";
import { useWorkspace, WorkspaceProvider } from "@/components/workspace";

interface Shell {
  /** The issue in the side panel. */
  openIssueId: number;
  openIssue: (id: number) => void;
  closeIssue: () => void;
  /** Opens the panel where a list of issues is on screen, otherwise the full page. */
  showIssue: (issue: IssueResponse) => void;
  newIssue: (projectId?: number) => void;
  newProject: () => void;
  openPalette: () => void;
  showShortcuts: () => void;
  setNavOpen: (open: boolean) => void;
}

const ShellContext = createContext<Shell | null>(null);

export function useShell() {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error("useShell must be used within AppShell");
  return shell;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace("/login");
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) {
    return <div className="text-muted grid h-dvh place-items-center" role="status">Loading Workly</div>;
  }
  return (
    <Suspense>
      <WorkspaceProvider>
        <ConfirmProvider>
          <Frame>{children}</Frame>
        </ConfirmProvider>
      </WorkspaceProvider>
    </Suspense>
  );
}

type OpenDialog = "palette" | "project" | "shortcuts" | { projectId: number } | null;

function Frame({ children }: { children: ReactNode }) {
  const { orgId, projects, issues, isLoading, error } = useWorkspace();
  const params = useParams<{ orgId?: string; projectId?: string; issueId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const [search, setSearch] = useUrlState();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [navOpen, setNavOpen] = useState(false);
  const openIssueId = params.issueId ? 0 : Number(search.get("issue"));

  const openIssue = useCallback(
    (id: number) => setSearch({ issue: String(id) }, !new URLSearchParams(window.location.search).has("issue")),
    [setSearch]
  );
  const closeIssue = useCallback(() => setSearch({ issue: null }), [setSearch]);

  const currentProject = Number(params.projectId) || issues.find((i) => i.id === openIssueId)?.projectId;
  const shell = useMemo<Shell>(
    () => ({
      openIssueId,
      openIssue,
      closeIssue,
      showIssue: (issue) =>
        params.orgId && !params.issueId
          ? openIssue(issue.id)
          : router.push(`/app/orgs/${orgId}/projects/${issue.projectId}/issues/${issue.id}`),
      newIssue: (projectId) => {
        const target = [projectId, currentProject, projects[0]?.id].find((id) => projects.some((p) => p.id === id));
        if (target) setDialog({ projectId: target });
      },
      newProject: () => setDialog("project"),
      openPalette: () => setDialog("palette"),
      showShortcuts: () => setDialog("shortcuts"),
      setNavOpen,
    }),
    [openIssueId, openIssue, closeIssue, params.orgId, params.issueId, orgId, currentProject, projects, router]
  );

  useShortcuts(shell, dialog === "palette", () => setDialog(null), navOpen);
  const close = () => setDialog(null);
  const missing = !!params.orgId && !orgId && !isLoading && !error;

  return (
    <ShellContext.Provider value={shell}>
      <MenuProvider>
        <div className="shell">
          <Sidebar open={navOpen} />
          <main className="main" key={pathname.startsWith("/app/orgs/") ? orgId : 0}>
            {missing ? (
              <>
                <PageHeader title="Organization not found" />
                <Empty title="You cannot open this organization" action={<button className="btn" onClick={() => router.push("/app/orgs")}>See your organizations</button>}>
                  It was deleted, or you are not a member.
                </Empty>
              </>
            ) : (
              children
            )}
          </main>
          {openIssueId > 0 && !!orgId && <IssuePanel />}
        </div>
        {dialog === "palette" && <CommandPalette onClose={close} />}
        {dialog === "project" && <NewProjectDialog onClose={close} />}
        {dialog === "shortcuts" && <Shortcuts onClose={close} />}
        {dialog && typeof dialog === "object" && <NewIssueDialog projectId={dialog.projectId} onClose={close} />}
      </MenuProvider>
    </ShellContext.Provider>
  );
}

/** Moves the panel to the next or previous issue on screen, in the order that the page shows. */
export function stepIssue(shell: Pick<Shell, "openIssueId" | "openIssue">, step: 1 | -1) {
  const rows = [...document.querySelectorAll<HTMLElement>(".main [data-issue]")];
  const index = rows.findIndex((row) => Number(row.dataset.issue) === shell.openIssueId);
  const next = rows[index < 0 ? 0 : index + step];
  if (!next) return;
  shell.openIssue(Number(next.dataset.issue));
  next.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function useShortcuts(shell: Shell, paletteOpen: boolean, closePalette: () => void, navOpen: boolean) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (paletteOpen) closePalette();
        else if (!document.querySelector("[role=dialog]")) shell.openPalette();
        return;
      }
      const target = event.target as HTMLElement;
      const typing = target.matches("input:not([type=checkbox]), textarea, select");
      if (event.defaultPrevented || document.querySelector("[role=dialog], [role=menu]")) return;
      if (event.key === "Escape") {
        if (typing) target.blur();
        else if (navOpen) shell.setNavOpen(false);
        else if (shell.openIssueId) shell.closeIssue();
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      const actions: Record<string, () => void> = {
        c: () => shell.newIssue(),
        j: () => stepIssue(shell, 1),
        k: () => stepIssue(shell, -1),
        "?": shell.showShortcuts,
        "/": () => document.getElementById("issue-filter")?.focus(),
      };
      if (!actions[event.key]) return;
      event.preventDefault();
      actions[event.key]();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shell, paletteOpen, closePalette, navOpen]);
}

const SHORTCUTS = [
  ["Search or jump to", "⌘", "K"],
  ["New issue", "C"],
  ["Filter issues", "/"],
  ["Next or previous issue", "J", "K"],
  ["Close", "Esc"],
  ["Show this list", "?"],
];

const Shortcuts = ({ onClose }: { onClose: () => void }) => (
  <Modal title="Keyboard shortcuts" onClose={onClose}>
    <div>
      {SHORTCUTS.map(([name, ...keys]) => (
        <div key={name} className="row border-line-soft min-h-9 border-b">
          <span className="flex-1">{name}</span>
          {keys.map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
        </div>
      ))}
    </div>
  </Modal>
);
