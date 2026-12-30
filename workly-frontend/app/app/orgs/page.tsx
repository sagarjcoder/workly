"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight, Plus } from "lucide-react";
import { useCreateOrganization } from "@/hooks/use-queries";
import { useUrlState } from "@/hooks/use-url-state";
import { formatTimestamp } from "@/lib/format";
import { PageHeader } from "@/components/shell/page-header";
import { Modal, ModalActions } from "@/components/ui/modal";
import { Empty, Loading } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export default function OrganizationsPage() {
  const { orgs, orgId, isLoading, error } = useWorkspace();
  const [params, setParams] = useUrlState();
  const create = () => setParams({ create: "true" });
  return (
    <>
      <PageHeader
        title="Organizations"
        actions={
          <button className="btn btn-primary" onClick={create}>
            <Plus size={16} />
            New organization
          </button>
        }
      />
      <div className="page-body">
        <div className="max-w-[720px]">
          {error ? (
            <Empty title="Workly could not load your organizations">{error.message}</Empty>
          ) : isLoading && !orgs.length ? (
            <Loading rows={3} />
          ) : !orgs.length ? (
            <Empty title="You are not in an organization">Create one, or accept an invitation in your Inbox.</Empty>
          ) : (
            <div className="rows">
              {orgs.map((o) => (
                <Link key={o.id} href={`/app/orgs/${o.id}`} className="plain-row hover:bg-[var(--hover)]">
                  <Building2 size={16} />
                  <span className="flex-1">
                    <span className="block font-semibold">{o.name}</span>
                    <span className="text-muted">Created {formatTimestamp(o.createdAt)}</span>
                  </span>
                  {o.id === orgId && <span className="tag tag-accent">Current</span>}
                  <ChevronRight size={16} />
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
      {params.get("create") === "true" && <NewOrganization onClose={() => setParams({ create: null })} />}
    </>
  );
}

function NewOrganization({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const create = useCreateOrganization();
  const [demo, setDemo] = useState(false);
  const [name, setName] = useState("");
  return (
    <Modal
      title="New organization"
      onClose={onClose}
      onSubmit={() => create.mutate({ name: name.trim(), demo }, { onSuccess: (org) => router.push(`/app/orgs/${org.id}`) })}
      footer={<ModalActions submit="Create organization" busy={create.isPending} onCancel={onClose} />}
    >
      <label className="field">
        <span>Organization name</span>
        <input className="input" autoFocus required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="row"><input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />Include two demo projects and sample issues</label>
    </Modal>
  );
}
