"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu, Plus } from "lucide-react";
import { useShell } from "@/components/shell/app-shell";
import { useWorkspace } from "@/components/workspace";

export interface Tab {
  href: string;
  label: string;
}

export function PageHeader({ title, actions, tabs }: { title: ReactNode; actions?: ReactNode; tabs?: Tab[] }) {
  const pathname = usePathname();
  const { setNavOpen } = useShell();
  return (
    <header className="page-header">
      <div className="page-title">
        <button className="icon-btn menu-toggle" aria-label="Open navigation" onClick={() => setNavOpen(true)}>
          <Menu size={16} />
        </button>
        {typeof title === "string" ? <h1>{title}</h1> : title}
        <span className="flex-1" />
        {actions}
      </div>
      {tabs && (
        <nav className="tabs" aria-label="Views">
          {tabs.map((tab) => (
            <Link key={tab.href} href={tab.href} aria-current={tab.href.split("?")[0] === pathname ? "page" : undefined}>
              {tab.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}

export function NewIssueButton() {
  const { newIssue } = useShell();
  const { projects } = useWorkspace();
  if (!projects.length) return null;
  return (
    <button className="btn btn-primary" onClick={() => newIssue()} title="New issue (C)" aria-label="New issue">
      <Plus size={16} />
      <span className="hide-narrow">New issue</span>
    </button>
  );
}
