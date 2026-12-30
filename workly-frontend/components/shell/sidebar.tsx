"use client";

import { Brand } from "@/components/brand";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  BookOpen, Building2, ChartNoAxesColumn, ChevronsUpDown, FolderClosed, Inbox, Keyboard, ListTodo, LogOut, Moon, Plus, Search,
  Settings2, Sun, User, Users,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { isOpen } from "@/lib/issues";
import { useUnreadCount } from "@/hooks/use-queries";
import { useShell } from "@/components/shell/app-shell";
import { MenuItem, MenuLabel, MenuSeparator, useMenu } from "@/components/ui/menu";
import { Avatar, ProjectCode } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

function NavLink({ href, icon: Icon, children, badge }: { href: string; icon: ComponentType<{ size: number }>; children: ReactNode; badge?: ReactNode }) {
  const current = usePathname() === href;
  return (
    <Link href={href} aria-current={current ? "page" : undefined}>
      <Icon size={16} />
      {children}
      {badge}
    </Link>
  );
}

export function Sidebar({ open }: { open: boolean }) {
  const { orgId, org, projects, issues, userId, canManage } = useWorkspace();
  const { user } = useAuth();
  const { newProject, openPalette, setNavOpen } = useShell();
  const { data: unread = 0 } = useUnreadCount();
  const openMenu = useMenu();
  const { projectId } = useParams<{ projectId?: string }>();
  const pathname = usePathname();
  const base = `/app/orgs/${orgId}`;
  const mine = issues.filter((i) => (i.assigneeId === userId || i.collaboratorIds.includes(userId)) && isOpen(i)).length;

  return (
    <>
      <aside
        className="sidebar"
        aria-label="Sidebar"
        data-open={open}
        onClick={(event) => (event.target as Element).closest("a") && setNavOpen(false)}
      >
        <button className="sidebar-account" onClick={(e) => openMenu(e.currentTarget, <OrgMenu />)}>
          <Brand compact />
          <span className="flex-1 truncate font-semibold">{org?.name ?? "Workly"}</span>
          <ChevronsUpDown size={16} />
        </button>
        <button className="sidebar-search" onClick={openPalette}>
          <Search size={16} />
          <span className="flex-1 truncate">Search or jump to</span>
          <kbd>⌘K</kbd>
        </button>

        <nav className="sidebar-nav" aria-label="Main">
          {!!orgId && (
            <NavLink href={base} icon={ListTodo} badge={mine > 0 && <em>{mine}</em>}>
              My work
            </NavLink>
          )}
          <NavLink
            href="/app/inbox"
            icon={Inbox}
            badge={unread > 0 && <em data-unread aria-label={`${unread} unread`}>{unread}</em>}
          >
            Inbox
          </NavLink>
        </nav>

        {!!orgId && (
          <>
            <div className="sidebar-heading">
              Projects
              {canManage && (
                <button aria-label="New project" title="New project" onClick={newProject}>
                  <Plus size={16} />
                </button>
              )}
            </div>
            <nav className="sidebar-nav" aria-label="Projects">
              {projects.map((p) => {
                const count = issues.filter((i) => i.projectId === p.id && isOpen(i)).length;
                return (
                  <Link
                    key={p.id}
                    href={`${base}/projects/${p.id}/board`}
                    aria-current={pathname.startsWith("/app/orgs") && Number(projectId) === p.id ? "page" : undefined}
                  >
                    <ProjectCode project={p} />
                    <span className="truncate">{p.name}</span>
                    {count > 0 && <em title="Open issues">{count}</em>}
                  </Link>
                );
              })}
              {!projects.length && <span className="px-2 py-0.5 text-[var(--sidebar-faint)]">No projects yet</span>}
            </nav>
            <div className="sidebar-heading">Workspace</div>
            <nav className="sidebar-nav" aria-label="Workspace">
              <NavLink href={`${base}/overview`} icon={ChartNoAxesColumn}>Overview</NavLink>
              <NavLink href={`${base}/projects`} icon={FolderClosed}>All projects</NavLink>
              <NavLink href={`${base}/members`} icon={Users}>People</NavLink>
              {canManage && <NavLink href={`${base}/settings`} icon={Settings2}>Settings</NavLink>}
            </nav>
          </>
        )}

        <div className="min-h-4" />
        <div className="sidebar-footer">
          <button className="sidebar-account" aria-label="Your account" onClick={(e) => openMenu(e.currentTarget, <AccountMenu />)}>
            <Avatar id={userId} name={user?.name} size={26} />
            <span className="flex-1 truncate">{user?.name}</span>
            <ChevronsUpDown size={16} />
          </button>
        </div>
      </aside>
      <div className="sidebar-shade" onClick={() => setNavOpen(false)} />
    </>
  );
}

function OrgMenu() {
  const { orgs, orgId } = useWorkspace();
  const router = useRouter();
  return (
    <>
      <MenuLabel>Organizations</MenuLabel>
      {orgs.map((o) => (
        <MenuItem key={o.id} icon={<Building2 size={16} />} checked={o.id === orgId} onSelect={() => router.push(`/app/orgs/${o.id}`)}>
          {o.name}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem onSelect={() => router.push("/app/orgs")}>Manage organizations</MenuItem>
      <MenuItem icon={<Plus size={16} />} onSelect={() => router.push("/app/orgs?create=true")}>
        New organization
      </MenuItem>
    </>
  );
}

function AccountMenu() {
  const { logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { showShortcuts } = useShell();
  const router = useRouter();
  const dark = resolvedTheme === "dark";
  return (
    <>
      <MenuItem icon={<User size={16} />} onSelect={() => router.push("/app/profile")}>Profile</MenuItem>
      <MenuItem icon={dark ? <Sun size={16} /> : <Moon size={16} />} onSelect={() => setTheme(dark ? "light" : "dark")}>
        {dark ? "Light theme" : "Dark theme"}
      </MenuItem>
      <MenuItem icon={<Keyboard size={16} />} onSelect={showShortcuts}>Keyboard shortcuts</MenuItem>
      <MenuItem icon={<BookOpen size={16} />} onSelect={() => router.push("/docs")}>Installation docs</MenuItem>
      <MenuSeparator />
      <MenuItem icon={<LogOut size={16} />} onSelect={() => void logout()}>Log out</MenuItem>
    </>
  );
}
