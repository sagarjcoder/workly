"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import * as Dialog from "@radix-ui/react-dialog";
import { Building2, ChartNoAxesColumn, FolderClosed, Inbox, Mail, ListTodo, Moon, Plus, Search, Settings2, Sun, User, Users } from "lucide-react";
import { isOpen, issueKey } from "@/lib/issues";
import { useShell } from "@/components/shell/app-shell";
import { Empty, ProjectCode, StatusIcon } from "@/components/ui/pieces";
import { useColumnNames, useWorkspace } from "@/components/workspace";

interface Result {
  group: string;
  icon: ReactNode;
  text: string;
  note?: ReactNode;
  run: () => void;
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { orgId, orgs, projects, issues, userId, canManage } = useWorkspace();
  const columnName = useColumnNames();
  const { showIssue, newIssue, newProject } = useShell();
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const results = useMemo(() => {
    const search = query.trim().toLowerCase();
    const matches = (text: string) => text.toLowerCase().includes(search);
    const dark = resolvedTheme === "dark";
    const base = `/app/orgs/${orgId}`;
    const list: Result[] = issues
      .filter((i) => (search ? matches(`${i.title} ${issueKey(i.id)}`) : (i.assigneeId === userId || i.collaboratorIds.includes(userId)) && isOpen(i)))
      .slice(0, search ? 8 : 4)
      .map((i) => ({
        group: search ? "Issues" : "Your open issues",
        icon: <StatusIcon column={columnName(i.columnId)} status={i.status} />,
        text: i.title,
        note: issueKey(i.id),
        run: () => showIssue(i),
      }));
    for (const p of projects.filter((project) => matches(project.name))) {
      list.push({ group: "Projects", icon: <ProjectCode project={p} />, text: p.name, run: () => router.push(`${base}/projects/${p.id}/board`) });
    }
    const add = (group: string, icon: ReactNode, text: string, run: () => void, note?: ReactNode, words = "") => {
      if (matches(text + words)) list.push({ group, icon, text, run, note });
    };
    if (projects.length) add("Actions", <Plus size={16} />, "New issue", () => newIssue(), <kbd>C</kbd>);
    if (canManage) add("Actions", <Plus size={16} />, "New project", newProject);
    add("Actions", dark ? <Sun size={16} /> : <Moon size={16} />, `Switch to ${dark ? "light" : "dark"} theme`, () => setTheme(dark ? "light" : "dark"));
    const page = (icon: ReactNode, text: string, href: string) => add("Go to", icon, text, () => router.push(href));
    if (orgId) page(<ListTodo size={16} />, "My work", base);
    page(<Inbox size={16} />, "Inbox", "/app/inbox");
    if (orgId) {
      page(<ChartNoAxesColumn size={16} />, "Overview", `${base}/overview`);
      page(<FolderClosed size={16} />, "All projects", `${base}/projects`);
      page(<Users size={16} />, "People", `${base}/members`);
      if (canManage) page(<Mail size={16} />, "Invites", `${base}/invites`);
      if (canManage) page(<Settings2 size={16} />, "Workspace settings", `${base}/settings`);
    }
    page(<User size={16} />, "Profile", "/app/profile");
    page(<Building2 size={16} />, "Organizations", "/app/orgs");
    if (search) {
      for (const org of orgs) {
        add("Workspaces", <Building2 size={16} />, org.name, () => router.push(`/app/orgs/${org.id}`));
      }
    }
    return list;
  }, [query, issues, columnName, orgs, projects, userId, canManage, orgId, resolvedTheme, setTheme, router, showIssue, newIssue, newProject]);

  const run = (index: number) => {
    const result = results[index];
    if (!result) return;
    onClose();
    result.run();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay">
          <Dialog.Content className="dialog dialog-wide" aria-describedby={undefined}>
            <Dialog.Title className="sr-only">Search</Dialog.Title>
            <label className="palette-input">
              <Search size={16} />
              <input
                autoFocus
                autoComplete="off"
                role="combobox"
                aria-expanded
                aria-controls="palette-results"
                aria-activedescendant={results.length ? `result-${selected}` : undefined}
                aria-label="Search"
                placeholder="Search issues, projects and pages"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected(0);
                }}
                onKeyDown={(e) => {
                  const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                  if (step) {
                    e.preventDefault();
                    const next = Math.min(Math.max(selected + step, 0), results.length - 1);
                    setSelected(next);
                    document.getElementById(`result-${next}`)?.scrollIntoView({ block: "nearest" });
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    run(selected);
                  }
                }}
              />
              <kbd>Esc</kbd>
            </label>
            <div className="palette-results" id="palette-results" role="listbox" aria-label="Results">
              {results.map((result, index) => (
                <div key={index} role="presentation">
                  {result.group !== results[index - 1]?.group && <div className="menu-label">{result.group}</div>}
                  <button id={`result-${index}`} role="option" aria-selected={index === selected} tabIndex={-1} onClick={() => run(index)}>
                    {result.icon}
                    <span className="flex-1 truncate">{result.text}</span>
                    <span className="text-muted">{result.note}</span>
                  </button>
                </div>
              ))}
              {!results.length && <Empty title="No results">Try a title, an issue key or a project name.</Empty>}
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
