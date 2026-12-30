"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications, useUnreadCount } from "@/hooks/use-queries";
import type { Notification } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { onRowClick } from "@/components/issues/issue-row";
import { InboxHeader } from "@/components/people/inbox-header";
import { Empty, Loading } from "@/components/ui/pieces";

const PAGE_SIZE = 20;

/** Only paths inside this app. The payload is stored data, so never follow it blindly. */
function target(notification: Notification): string | null {
  try {
    const payload = notification.actionPayload;
    const data = typeof payload === "string" ? JSON.parse(payload) : payload;
    const path = data?.acceptUrl || data?.issueUrl || (data?.inviteToken && `/invite/${data.inviteToken}`);
    return typeof path === "string" && /^\/(invite|app)\//.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** Invite messages contain a raw database time, which the invitation itself shows properly. */
const message = (n: Notification) => (n.type === "INVITE_RECEIVED" ? n.message.replace(/ Invitation expires at .*$/, "") : n.message);

export default function InboxPage() {
  const router = useRouter();
  const [page, setPage] = useState(0);
  const { data, isLoading, error } = useNotifications(page, PAGE_SIZE);
  const { data: unread = 0 } = useUnreadCount();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const list = data?.content ?? [];

  const open = (n: Notification) => {
    if (!n.read) markRead.mutate(n.id);
    const path = target(n);
    if (path) router.push(path);
  };

  return (
    <>
      <InboxHeader
        actions={
          unread > 0 && (
            <button className="btn" disabled={markAll.isPending} onClick={() => markAll.mutate(undefined)}>
              Mark all as read
            </button>
          )
        }
      />
      <div className="page-body">
        <div className="max-w-[720px]">
          {isLoading ? (
            <Loading />
          ) : error && !data ? (
            <Empty title="Workly could not load your notifications">{error.message}</Empty>
          ) : !list.length ? (
            <Empty title="No notifications">Comments on your issues and invitations appear here.</Empty>
          ) : (
            <div className="rows">
              {list.map((n) => (
                <div key={n.id} className="issue-row py-2" onClick={onRowClick(() => open(n))}>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: n.read ? "none" : "var(--ring)" }} />
                  <button className={`flex-1 ${n.read ? "text-muted" : "font-medium"}`} onClick={() => open(n)}>
                    {!n.read && <span className="sr-only">Unread. </span>}
                    {message(n)}
                  </button>
                  <time className="text-muted" dateTime={n.createdAt} title={new Date(n.createdAt).toLocaleString()}>
                    {timeAgo(n.createdAt)}
                  </time>
                  {n.read ? (
                    <span className="w-7 shrink-0" />
                  ) : (
                    <button className="icon-btn" title="Mark as read" aria-label="Mark as read" onClick={() => markRead.mutate(n.id)}>
                      <Check size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {data && data.totalPages > 1 && (
            <div className="row mt-4 justify-end">
              <button className="btn btn-sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="text-muted">Page {page + 1} of {data.totalPages}</span>
              <button className="btn btn-sm" disabled={page + 1 >= data.totalPages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
