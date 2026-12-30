"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark } from "lucide-react";
import { toast } from "sonner";
import { useUrlState } from "@/hooks/use-url-state";
import { useProjectMembers } from "@/hooks/use-queries";
import { useWorkspace } from "@/components/workspace";
import { useConfirm, Modal, ModalActions } from "@/components/ui/modal";
import { Section } from "@/components/ui/pieces";
import { apiRequest } from "@/lib/api";
import { FILTER_KEYS } from "@/lib/issues";
import type { IssueResponse } from "@/lib/types";

type Item = { id: number; name: string; category: string; detail: string; target?: string; ownerId?: number };
type NewItem = Omit<Item, "id">;

export function usePlanning(projectId: number) {
  const { orgId } = useWorkspace();
  const client = useQueryClient();
  const path = `/orgs/${orgId}/projects/${projectId}/planning`;
  const list = useQuery({ queryKey: ["planning", orgId, projectId], enabled: !!projectId && !!orgId, queryFn: () => apiRequest<Item[]>(path) });
  const change = useMutation({
    mutationFn: (item: NewItem | number) => typeof item === "number" ?
      apiRequest(path + "/" + item, { method: "DELETE" }) : apiRequest(path, { method: "POST", body: JSON.stringify(item) }),
    onSuccess: () => Promise.all(["planning", "issues"].map((k) => client.invalidateQueries({ queryKey: [k, orgId, projectId] }))),
    onError: (error) => toast.error(error.message),
  });
  return { items: list.data ?? [], change, error: list.error };
}

export function SavedViews({ projectId }: { projectId: number }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const { items, change } = usePlanning(projectId);
  const views = items.filter((v) => v.category === "view");
  const [params, setParams] = useUrlState();
  const close = () => { setOpen(false); setName(""); };
  return <>
    <button className="btn btn-sm" title="Saved views" aria-label="Saved views" onClick={() => setOpen(true)}><Bookmark size={14} />Views</button>
    {open && <Modal title="Saved views" onClose={close} onSubmit={() => {
      const detail = new URLSearchParams();
      for (const k of FILTER_KEYS) if (params.has(k)) detail.set(k, params.get(k)!);
      change.mutate({ name, category: "view", detail: detail.toString() || "all" }, { onSuccess: close });
    }} footer={<ModalActions submit="Save view" busy={change.isPending} onCancel={close} />}>
      {views.map((v) => <div className="plain-row" key={v.id}>
        <button type="button" className="text-link truncate" onClick={() => {
          const q = new URLSearchParams(v.detail);
          setParams(Object.fromEntries(FILTER_KEYS.map((key) => [key, q.get(key)])));
          close();
        }}>{v.name}</button>
        <button type="button" className="btn btn-sm ml-auto" disabled={change.isPending} onClick={() => change.mutate(v.id)}>Remove</button>
      </div>)}
      <label className="field">Save these filters for this project
        <input className="input" autoFocus placeholder="View name" required maxLength={90} value={name} onChange={(e) => setName(e.target.value)} />
        <small>Only you can see your saved views.</small>
      </label>
    </Modal>}
  </>;
}

export function PlanningFields({ issue, update }: { issue: IssueResponse; update: (data: object) => void }) {
  const { orgId, canManage } = useWorkspace();
  const { items, change, error } = usePlanning(issue.projectId);
  const people = useProjectMembers(orgId, issue.projectId);
  const [repeat, setRepeat] = useState(issue.repeatEvery);
  const [next, setNext] = useState(issue.nextRun ?? "");
  const [template, setTemplate] = useState("");
  const links = useQuery({
    queryKey: ["links", orgId, issue.projectId, issue.id],
    queryFn: () => apiRequest<{ id: number; url: string; merged: boolean; label: string }[]>(`/orgs/${orgId}/projects/${issue.projectId}/issues/${issue.id}/links`),
  });
  return <>
    {error && <p role="alert">{error.message}</p>}
    <div className="grid gap-2 sm:grid-cols-2">
      <label>Start date<input className="input" type="date" max={issue.dueDate ?? undefined} value={issue.startOn ?? ""} onChange={(e) => update({ startOn: e.target.value })} /></label>
      <label>Milestone or release<select className="input" value={issue.milestoneId ?? 0} onChange={(e) => update({ milestoneId: +e.target.value })}>
        <option value={0}>None</option>
        {items.filter((i) => i.category === "milestone" || i.category === "release").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
    </div>
    <details><summary className="cursor-pointer">Additional assignees · {issue.collaboratorIds.length}</summary>
      <div className="mt-2 grid gap-2">
        {people.data?.filter((m) => m.userId !== issue.assigneeId).map((m) =>
          <label className="row" key={m.userId}>
            <input type="checkbox" checked={issue.collaboratorIds.includes(m.userId)} onChange={(e) =>
              update({ collaboratorIds: e.target.checked ? [...issue.collaboratorIds, m.userId] : issue.collaboratorIds.filter((id) => id !== m.userId) })} />
            {m.userName}
          </label>)}
        {(!people.data || people.data.length <= Number(Boolean(issue.assigneeId))) && <small>No other project members</small>}
      </div>
    </details>
    <div className="grid gap-2">
      <label>Repeat issue<select className="input" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
        <option value="">Never</option><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option>
      </select></label>
      {repeat && <label>Next occurrence (UTC)<input className="input" type="date" value={next} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setNext(e.target.value)} /></label>}
      {(repeat !== issue.repeatEvery || (repeat && next !== issue.nextRun)) &&
        <button className="btn" disabled={!!repeat && !next} onClick={() => update({ repeatEvery: repeat, nextRun: next || undefined })}>Save repeat schedule</button>}
      {issue.nextRun && <small>Creates a new issue on {issue.nextRun}. Archive the original to pause.</small>}
    </div>
    {items.filter((i) => i.category === "field").map((f) => {
      const value = issue.customValues[f.id] ?? "";
      const save = (v: string) => update({ customValues: { [f.id]: v } });
      return <label key={f.id + ":" + value} className="field">{f.name}
        {f.detail === "Checkbox" ?
          <input type="checkbox" checked={value === "true"} onChange={(e) => save(String(e.target.checked))} /> :
          <input className="input" type={f.detail.toLowerCase()} step={f.detail === "Number" ? "any" : undefined} maxLength={500} defaultValue={value} onBlur={(e) => { if (value !== e.target.value) save(e.target.value); }} />}
      </label>;
    })}
    {links.data?.map((link) => <a key={link.id} href={link.url} target="_blank" rel="noopener noreferrer" className="text-link truncate">{link.merged ? "Merged" : "Source"} · {link.label}</a>)}
    {canManage && <details><summary className="cursor-pointer">Save as issue template</summary>
      <form className="row mt-2" onSubmit={(e) => {
        e.preventDefault();
        const { title, description, kind, priority } = issue;
        change.mutate({ category: "template", name: template, detail: JSON.stringify({ title, description: description ?? "", kind, priority }) },
          { onSuccess: () => { setTemplate(""); toast.success("Template saved"); } });
      }}>
        <input required className="input" maxLength={90} aria-label="Template name" placeholder="Template name" value={template} onChange={(e) => setTemplate(e.target.value)} />
        <button className="btn" disabled={change.isPending}>Save template</button>
      </form>
    </details>}
  </>;
}

const categories = { field: "Custom field", milestone: "Milestone", release: "Release", rule: "Automation" };
export function PlanningSettings({ projectId }: { projectId: number }) {
  const { items, change, error } = usePlanning(projectId);
  const [kind, setKind] = useState("field");
  const [event, setEvent] = useState("created");
  const confirm = useConfirm();
  return <div className="mt-8">
    <Section title="Planning & automation" note="Project settings apply to all members. Save issue templates from an existing issue.">
      {error && <p role="alert">{error.message}</p>}
      {items.filter((i) => !i.ownerId).map((i) => <div className="plain-row" key={i.id}>
        <div className="min-w-0 flex-1"><p className="truncate">{i.name}</p><small className="text-muted capitalize">{i.category} · {i.target || (i.category === "template" ? JSON.parse(i.detail).kind : i.detail.replace(":", " → "))}</small></div>
        <button className="btn btn-sm" onClick={() => confirm({ title: "Remove " + i.name + "?", text: "This removes the setting and its saved values from this project.", action: "Remove", danger: true, onConfirm: () => change.mutate(i.id) })}>Remove</button>
      </div>)}
      <form className="border-line mt-3 grid gap-3 rounded-lg border p-4" onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fields = new FormData(form);
        const detail = kind === "rule" ? event + ":" + fields.get("action") : String(fields.get("detail") ?? "");
        change.mutate({ category: kind, name: String(fields.get("name")), detail, target: fields.get("target")?.toString() },
          { onSuccess: () => { const input = form.elements.namedItem("name") as HTMLInputElement;
            if (input.value === fields.get("name")) input.value = "";
            toast.success("Project setting added"); } });
      }}>
        <label className="field">Add to project<select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <input name="name" className="input" placeholder="Name" aria-label="Setting name" maxLength={90} required />
        {kind === "field" && <label className="field">Field type<select className="input" name="detail"><option>Text</option><option>Number</option><option>Date</option><option>Checkbox</option></select></label>}
        {(kind === "milestone" || kind === "release") && <label className="field">Target date<input type="date" className="input" required name="target" /></label>}
        {kind === "rule" && <>
          <label className="field">When<select className="input" value={event} onChange={(e) => setEvent(e.target.value)}>
            <option value="created">An issue is created</option><option value="completed">An issue is completed</option>
            <option value="urgent">Priority becomes urgent</option><option value="due">An open issue is due within a day</option><option value="merged">A linked change is merged</option>
          </select></label>
          <label className="field">Then<select key={event} className="input capitalize" name="action">
            {["notify reporter","notify assignees","notify admins","raise priority", ...(event === "merged" ? ["finish"] : [])].map((action) => <option key={action}>{action}</option>)}
          </select></label>
          <small>Notifications go to the Workly inbox. Merge rules require a configured Git webhook and a Done column.</small>
        </>}
        <button className="btn btn-primary justify-self-start" disabled={change.isPending}>Add setting</button>
      </form>
    </Section>
  </div>;
}
