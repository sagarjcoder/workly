"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { PlanningFields } from './planning';
import { useWorkspace } from "@/components/workspace";
import { useShell } from "@/components/shell/app-shell";
import { useConfirm } from "@/components/ui/modal";
import { Section } from "@/components/ui/pieces";
import { apiRequest } from "@/lib/api";
import { useColumns } from "@/hooks/use-queries";
import { STATUSES, issueKey } from "@/lib/issues";
import { formatTimestamp } from "@/lib/format";
import type { IssueResponse } from "@/lib/types";

type Attachment = { id: number; name: string; size: number; uploaderId: number };
type Entry = { id: number; authorId: number; author: string; minutes: number; note: string; createdAt: string };
type Preview = { count: number; firstTitle: string; csv: string };

function download(name: string, blob: Blob) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function useProjectTools(projectId: number) {
  const { orgId } = useWorkspace();
  const client = useQueryClient();
  const base = `/orgs/${orgId}/projects/${projectId}`;
  const change = useMutation({
    mutationFn: ({ path, method, data }: { path: string; method: string; data?: unknown }) =>
      apiRequest(base + path, { method, body: JSON.stringify(data) }),
    onError: (error) => toast.error(error.message),
    onSuccess: () => Promise.all(["columns", "issues", "activity", "sprints", "archived", "files", "hours", "comments"].map(
      (key) => client.invalidateQueries({ queryKey: [key, orgId, projectId] })
    )),
  });
  return { orgId, base, change };
}

export function IssueTools({ issue }: { issue: IssueResponse }) {
  const { issues, userId, canManage } = useWorkspace();
  const { orgId, base, change } = useProjectTools(issue.projectId);
  const shell = useShell();
  const confirm = useConfirm();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const path = `/issues/${issue.id}`;
  const choices = issues.filter((i) => i.projectId === issue.projectId && i.id !== issue.id);
  const query = (key: string) => ({
    queryKey: [key, orgId, issue.projectId, issue.id],
    enabled: open,
  });
  const files = useQuery({ ...query("files"), queryFn: () => apiRequest<Attachment[]>(base + path + "/files") });
  const hours = useQuery({ ...query("hours"), queryFn: () => apiRequest<Entry[]>(base + path + "/hours") });
  const update = (data: object) => change.mutate({ path, method: "PUT", data });
  function upload(file?: File) {
    if (!file) return;
    if (!file.size || file.size > 3 * 1024 * 1024) return toast.error("Choose a nonempty file up to 3 MiB.");
    const reader = new FileReader();
    reader.onload = () => change.mutate({ path: path + "/files", method: "POST", data: {
      name: file.name, content: String(reader.result).split(",")[1],
    } });
    reader.onerror = () => toast.error("Could not read this file");
    reader.readAsDataURL(file);
  }
  async function fetchFile(file: Attachment) {
    try {
      const { content } = await apiRequest<{ content: string }>(base + path + "/files/" + file.id);
      download(file.name, new Blob([Uint8Array.from(atob(content), (s) => s.charCodeAt(0))], { type: "application/octet-stream" }));
    } catch { toast.error("Download failed"); }
  }
  const total = hours.data?.reduce((sum, entry) => sum + entry.minutes, 0) ?? 0;
  return (
    <details className="border-line my-3 border-y py-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="text-muted cursor-pointer font-medium">{issue.kind} · Links, files & time · Planning{issue.blockerId ? ` · Blocked by ${issueKey(issue.blockerId)}` : ""}</summary>
      <fieldset className="mt-3 grid min-w-0 gap-3" disabled={change.isPending}>
        {open && <PlanningFields issue={issue} update={update} />}
        <label>Issue type
          <select className="input" value={issue.kind} onChange={(e) => update({ kind: e.target.value })}>
            {["Task", "Bug", "Story", "Epic", "Improvement"].map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        {(["parentId", "blockerId"] as const).map((key) => (
          <label key={key} className="min-w-0">{key === "parentId" ? "Parent issue" : "Blocked by"}
            <select className="input truncate" value={issue[key] ?? 0} onChange={(e) => update({ [key]: Number(e.target.value) })}>
              <option value={0}>None</option>
              {issue[key] && !choices.some((i) => i.id === issue[key]) && <option value={issue[key]!}>Archived · {issueKey(issue[key]!)}</option>}
              {choices.map((i) => <option key={i.id} value={i.id}>{issueKey(i.id)} · {i.title}</option>)}
            </select>
          </label>
        ))}
        {choices.filter((i) => i.parentId === issue.id || i.blockerId === issue.id).map((i) =>
          <a className="truncate underline" key={i.id} href={`/app${base}/issues/${i.id}`}>{i.parentId === issue.id ? "Child" : "Blocks"} · {i.title}</a>
        )}
        <label className="grid gap-2"><span className="row"><Paperclip size={14} /> Attach file · up to 3 MiB</span>
          <input type="file" className="input" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {(files.error || hours.error) && <p role="alert">Could not load files or time entries. Reopen to retry.</p>}
        {files.data?.map((f) => <div key={f.id} className="row">
          <button className="truncate underline" onClick={() => fetchFile(f)}>{f.name}</button>
          <span className="text-muted shrink-0">{Math.ceil(f.size / 1024)} KiB</span>
          {(canManage || userId === f.uploaderId) && <button className="icon-btn ml-auto" aria-label={`Remove ${f.name}`} onClick={() =>
            confirm({ title: "Remove attachment?", text: f.name, action: "Remove file", danger: true,
              onConfirm: () => change.mutate({ path: path + "/files/" + f.id, method: "DELETE" }) })
          }><X size={15} /></button>}
        </div>)}
        <strong>Time logged · {Math.floor(total / 60)}h {total % 60}m</strong>
        <form className="row flex-wrap" onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const fields = new FormData(form);
          change.mutate({ path: path + "/hours", method: "POST", data: { minutes: Number(fields.get("minutes")), note: fields.get("note") } },
            { onSuccess: () => form.reset() });
        }}>
          <input className="input max-w-24" name="minutes" aria-label="Minutes" placeholder="Minutes" type="number" required min={1} max={1440} />
          <input className="input flex-1" name="note" aria-label="Time note" placeholder="Note" maxLength={500} />
          <button className="btn">Log time</button>
        </form>
        {hours.data?.map((h) => <div key={h.id} className="row">
          <div className="min-w-0 break-words">{h.author} · {h.minutes} min · {h.note}<br /><small>{formatTimestamp(h.createdAt)}</small></div>
          {h.authorId === userId && <button className="icon-btn ml-auto" aria-label="Remove time entry" onClick={() =>
            change.mutate({ path: path + "/hours/" + h.id, method: "DELETE" })}><X size={15} /></button>}
        </div>)}
        <div className="row">
          <button className="btn" onClick={() => change.mutate({ path: "/issues", method: "POST", data: {
            title: ("Copy of " + issue.title).slice(0, 200), description: issue.description, kind: issue.kind, priority: issue.priority,
            columnId: issue.columnId, status: issue.status, storyPoints: issue.storyPoints, labelIds: issue.labels.map((l) => l.id),
          } }, { onSuccess: () => toast.success("Issue duplicated") })}>Duplicate issue</button>
          <button className="btn" onClick={() => confirm({
            title: "Archive issue?", text: "You can restore this issue in Project settings.", action: "Archive",
            onConfirm: () => change.mutateAsync({ path, method: "PUT", data: { archived: true } }).then(() => {
              if (shell.openIssueId === issue.id) shell.closeIssue();
              else router.replace("/app" + base + "/board");
            }, () => {}),
          })}>Archive issue</button>
        </div>
      </fieldset>
    </details>
  );
}

export function ProjectData({ projectId }: { projectId: number }) {
  const { canManage } = useWorkspace();
  const { orgId, base, change } = useProjectTools(projectId);
  const { data: columns = [] } = useColumns(orgId, projectId);
  const archived = useQuery({ queryKey: ["archived", orgId, projectId], queryFn: () => apiRequest<IssueResponse[]>(base + "/issues?archived=true") });
  const [preview, setPreview] = useState<Preview>();
  const check = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > 1048576) throw Error("Choose a CSV up to 1 MiB.");
      const csv = await file.text();
      const result = await apiRequest<Preview>(base + "/csv", { method: "POST", body: JSON.stringify({ preview: true, csv }) });
      return { ...result, csv };
    },
    onSuccess: setPreview, onError: (error) => toast.error(error.message),
  });
  async function exportIssues() {
    try {
      const result = await apiRequest<{ csv: string }>(base + "/csv");
      download(`workly-${projectId}.csv`, new Blob([result.csv], { type: "text/csv;charset=utf-8" }));
    } catch { toast.error("Could not export this project"); }
  }
  return (
    <div className="mt-8 grid gap-8">
      {canManage && <Section title="Column workflow" note="Choose how a column counts towards progress. A fixed status applies to existing and future issues, including archived ones. Automatic keeps existing statuses and uses the column name on future moves.">
        {columns.map((column) => <label key={column.id} className="plain-row">
          <span className="truncate">{column.name}</span>
          <select aria-label={`Status for ${column.name}`} className="input ml-auto max-w-40" disabled={change.isPending} value={column.mappedStatus ?? ""} onChange={(e) =>
            change.mutate({ path: "/columns/" + column.id, method: "PUT", data: { mappedStatus: e.target.value } })}>
            <option value="">Automatic</option>
            {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>)}
      </Section>}
      <Section title="Issue transfer" note="Download active issues as a spreadsheet. Files and discussion stay in Workly.">
        <button className="btn" onClick={exportIssues}>Export CSV</button>
        {canManage && <div className="mt-4 grid gap-2">
          <label>Import CSV · 500 rows, up to 1 MiB
            <input type="file" className="input mt-2" accept=".csv,text/csv" disabled={check.isPending || change.isPending} onChange={(e) => {
              const file = e.target.files?.[0];
              setPreview(undefined);
              if (file) check.mutate(file);
              e.target.value = "";
            }} />
          </label>
          <p className="text-muted">Include a title column. Optional columns are description, type, column, status, priority, dueDate and storyPoints. Each row creates a new issue.</p>
          {preview && <div className="row">
            <span className="truncate">First issue · {preview.firstTitle}</span>
            <button className="btn btn-primary" disabled={change.isPending} onClick={() => change.mutate({
              path: "/csv", method: "POST", data: { csv: preview.csv },
            }, { onSuccess: () => { setPreview(undefined); toast.success("Import complete"); } })}>Import {preview.count} {preview.count === 1 ? "issue" : "issues"}</button>
          </div>}
        </div>}
      </Section>
      <Section title="Archived issues" note="Restore an issue to its original column.">
        {archived.error && <p role="alert">{archived.error.message}</p>}
        {archived.data?.length === 0 && <p className="text-muted">No archived issues</p>}
        {archived.data?.map((item) => <div key={item.id} className="plain-row">
          <span className="truncate">{item.title}</span>
          <button className="btn ml-auto" disabled={change.isPending} onClick={() =>
            change.mutate({ path: "/issues/" + item.id, method: "PUT", data: { archived: false } })}>Restore</button>
        </div>)}
      </Section>
    </div>
  );
}
