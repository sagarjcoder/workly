"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Activity, ArrowLeft, Database, Download, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Section } from "@/components/ui/pieces";

type Snapshot = { id: number; state: string; started: string; size: number };
type Event = { id: number; actorId: number; orgId: number; projectId: number; issueId: number; at: string; action: string };
type Status = {
  brand: string; logo: string; quotaMb: number; retention: number; backupHour: number;
  database: string; version: string; users: number; signedIn: number; projects: number; issues: number;
  databaseBytes: number; attachmentBytes: number; heap: number; memory: number; pool: number; smtp: boolean;
  kafka: boolean; redis: boolean; git: string; webhook: boolean; directory: boolean; pendingMail: number; failedHooks: number;
  history: Snapshot[]; log: Event[];
};
const size = (n: number) => n < 1048576 ? Math.ceil(n / 1024) + " KiB" : (n / 1048576).toFixed(1) + " MiB";
const tabs = ["Overview", "Preferences", "Backups", "Audit log"];

export default function Admin() {
  const key = useRef("");
  const [data, setData] = useState<Status>();
  const [tab, setTab] = useState(tabs[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [release, setRelease] = useState("");
  const [logo, setLogo] = useState("");
  const [query, setQuery] = useState("");
  const lock = () => { key.current = ""; setData(undefined); setLogo(""); setError(""); setRelease(""); setTab(tabs[0]); };
  async function run(action: string, fields = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/server/control", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Workly-Key": key.current },
        body: JSON.stringify({ action, ...fields }),
      });
      if (!r.ok) {
        if (r.status === 403) lock();
        throw Error((await r.text()).slice(0, 160));
      }
      if (action === "updates") { setRelease((await r.json()).tag); return; }
      if (action === "download") {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await r.blob());
        a.download = "workly-" + Date.now() + ".dump";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        return;
      }
      const status: Status = await r.json();
      setData(status);
      setLogo(status.logo);
      if (action === "save") toast.success("Preferences saved");
      if (action === "backup") toast.success("Backup started. Refresh to check its progress.");
    } catch (e) { setError(e instanceof Error ? e.message : "Request failed"); }
    finally { setBusy(false); }
  }
  const alert = error && <p role="alert" className="my-3 rounded-lg bg-[var(--red-soft)] p-3 text-danger">{error}</p>;
  if (!data) return <main className="bg-surface-2 grid min-h-dvh place-items-center p-5">
    <form className="border-line grid w-full max-w-md gap-4 rounded-2xl border bg-[var(--background)] p-8 shadow-sm" onSubmit={(e) => {
      e.preventDefault(); key.current = String(new FormData(e.currentTarget).get("key")).trim(); void run("status");
    }}>
      <div className="row text-link"><Lock size={17} /> Workly · Operator access</div>
      <h1 className="text-2xl font-semibold tracking-tight">Server administration</h1>
      <p className="text-muted">Run this command in the Workly folder on your server. Use HTTPS or a private tunnel.</p>
      <code className="bg-ink break-words rounded-lg p-3 text-sm text-white">docker compose exec backend cat /var/lib/workly/setup-key</code>
      <label className="field">Operator key<input name="key" className="input" type="password" autoComplete="off" required /></label>
      {alert}
      <button disabled={busy} className="btn btn-primary">Unlock dashboard</button>
      <Link href="/" className="row text-muted"><ArrowLeft size={14} /> Back to Workly</Link>
    </form>
  </main>;

  const metrics = [["Signed in", data.signedIn + " / " + data.users], ["Projects", data.projects], ["Active issues", data.issues], [data.memory ? "API container" : "API heap", size(data.memory || data.heap)], ["Database size", size(data.databaseBytes)], ["Attachments", size(data.attachmentBytes)], ["Mail queued", data.pendingMail], ["Failed webhooks", data.failedHooks]];
  return <main className="mx-auto max-w-5xl px-5 py-10">
    <div className="row mb-2 text-[var(--accent-text)]"><Activity size={16} /> {data.brand} · Server administration</div>
    <div className="row mb-6 flex-wrap">
      <h1 className="mr-auto text-3xl font-semibold tracking-tight">Server overview</h1>
      <button className="btn" disabled={busy} onClick={() => run("status")}><RefreshCw size={14} /> Refresh</button>
      <button className="btn" disabled={busy} onClick={lock}><Lock size={14} /> Lock</button>
    </div>
    <div className="row border-line mb-6 flex-wrap border-b pb-4">{tabs.map((t) => <button key={t} className={`btn ${tab === t ? "btn-primary" : "btn-ghost"}`} onClick={() => setTab(t)}>{t}</button>)}</div>
    {alert}
    {tab === tabs[0] && <div className="grid gap-8">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{metrics.map(([label, n]) => <div key={label} className="bg-surface-2 rounded-xl p-5">
        <p className="text-muted">{label}</p><strong className="mt-2 block text-2xl tabular-nums">{n}</strong>
      </div>)}</div>
      <Section title="Services" note="Signed-in users have at least one active session. Connector status shows configuration. Use setup to test a connection.">
        <div className="plain-row"><Database size={16} /> PostgreSQL · {data.database}<span className="ml-auto text-[var(--green)]">Connected · {data.pool} {data.pool === 1 ? "connection" : "connections"} in use</span></div>
        {Object.entries({ SMTP:data.smtp, Kafka:data.kafka, Redis:data.redis, "Source control":data.git, "Outgoing webhook":data.webhook, "Company directory":data.directory }).map(([name,on]) =>
          <div key={name} className="plain-row">{name}<span className="text-muted ml-auto">{on ? typeof on === "string" ? on : "Configured" : "Off"}</span></div>)}
        <a href="/setup" className="btn mt-3">Manage mail, Kafka and access</a>
      </Section>
      <Section title="Workly releases" note="This optional check contacts GitHub for the latest public release.">
        <p>Installed · {data.version}</p>
        {release && <a className="text-link" href="https://github.com/sagarjcoder/workly/releases/latest">{release === data.version ? "Up to date" : "Latest release · " + release}</a>}
        <div><button disabled={busy} className="btn mt-3" onClick={() => run("updates")}>Check for updates</button></div>
      </Section>
    </div>}
    {tab === tabs[1] && <form className="grid max-w-xl gap-5" onSubmit={(e) => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      void run("save", { brand: fields.get("brand"), logo, quotaMB: Number(fields.get("quota")), backupHour: Number(fields.get("hour") ?? -1), retention: Number(fields.get("retention")) });
    }}>
      <label className="field">Display name<input name="brand" className="input" defaultValue={data.brand} maxLength={60} required /></label>
      <label className="field">Logo and favicon · PNG, 512 × 512 maximum, up to 128 KiB
        <input className="input" type="file" accept="image/png" onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > 131072) return void toast.error("Choose a PNG up to 128 KiB");
          const reader = new FileReader();
          reader.onload = () => setLogo(String(reader.result).split(",")[1]);
          reader.readAsDataURL(file);
        }} />
      </label>
      {logo && <div className="row"><span className="size-10 bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url(data:image/png;base64,${logo})` }} /><button type="button" className="btn" onClick={() => setLogo("")}>Clear logo</button></div>}
      <label className="field">Total attachment limit in MiB<input name="quota" className="input" type="number" required min={0} max={1048576} defaultValue={data.quotaMb} /><small>Zero allows unlimited storage. Lowering the limit keeps existing files.</small></label>
      {data.database === "bundled" && <label className="field">Daily backup (UTC)<select className="input" name="hour" defaultValue={data.backupHour}>
        <option value={-1}>Off</option>{Array.from({length:24},(_,i) => <option key={i} value={i}>{String(i).padStart(2,"0")}:00</option>)}
      </select></label>}
      <label className="field">Backups to retain<input name="retention" className="input" type="number" required min="1" max="90" defaultValue={data.retention} /><small>Older snapshots expire after a successful backup. Keep encrypted copies off this VM.</small></label>
      <button disabled={busy} className="btn btn-primary justify-self-start">Save preferences</button>
    </form>}
    {tab === tabs[2] && <Section title="Database backups" note="Database dumps include files. Save instance settings separately and keep a copy off the VM. Restore from the server following the deployment guide.">
      {data.database === "bundled" ? <div className="row my-4 flex-wrap">
        <button className="btn btn-primary" disabled={busy} onClick={() => run("backup")}>Back up now</button>
        <button className="btn" onClick={() => setTab(tabs[1])}>{data.backupHour < 0 ? "Set schedule" : "Daily at " + data.backupHour + ":00 UTC"}</button>
      </div> : <p>Manage external PostgreSQL backups through your database provider.</p>}
      {data.history.map((h) => <div key={h.id} className="plain-row flex-wrap">
        {new Date(h.started).toLocaleString()} · {h.state} · {size(h.size)}
        {h.state === "Ready" && <button disabled={busy} className="btn ml-auto" onClick={() => run("download",{id:h.id})}><Download size={15} /> Download</button>}
      </div>)}
    </Section>}
    {tab === tabs[3] && <Section title="Recent activity" note="Latest 100 workspace and project writes. The log excludes request bodies and credentials.">
      <input className="input my-4" aria-label="Filter activity" placeholder="Filter activity" value={query} onChange={(e) => setQuery(e.target.value)} />
      {data.log.filter((l) => l.action.toLowerCase().includes(query.toLowerCase())).map((l) => <div className="border-line border-b py-3" key={l.id}>
        <div className="break-all font-mono text-xs">{l.action}</div>
        <small className="text-muted">{new Date(l.at).toLocaleString()} · {l.actorId ? "User " + l.actorId : "System"} {l.orgId ? "· Workspace " + l.orgId : ""} {l.projectId ? "· Project " + l.projectId : ""} {l.issueId ? "· WRK-" + l.issueId : ""}</small>
      </div>)}
    </Section>}
  </main>;
}
