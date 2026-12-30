"use client";

import { useRouter } from "next/navigation";
import { useDeleteOrganization, useUpdateOrganization } from "@/hooks/use-queries";
import { PageHeader } from "@/components/shell/page-header";
import { useConfirm } from "@/components/ui/modal";
import { NameForm } from "@/components/ui/name-form";
import { Empty, Loading } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

export default function OrganizationSettingsPage() {
  const { org, orgId, canManage, isOwner, isLoading } = useWorkspace();
  const update = useUpdateOrganization();
  const remove = useDeleteOrganization();
  const confirm = useConfirm();
  const router = useRouter();

  return (
    <>
      <PageHeader title="Workspace settings" />
      <div className="page-body">
        <div className="max-w-[520px]">
          {isLoading || !org ? (
            <Loading rows={3} />
          ) : !canManage ? (
            <Empty title="Only administrators change these settings">Ask an owner or admin of {org.name}.</Empty>
          ) : (
            <>
              <NameForm
                key={org.id}
                label="Organization name"
                name={org.name}
                maxLength={80}
                button="Save changes"
                busy={update.isPending}
                onSave={(name) => update.mutate({ orgId, name })}
              />
              <label className="field mt-4">
                <span>Slug</span>
                <input className="input" disabled value={org.slug} />
                <small>Workly creates the slug. You cannot change it.</small>
              </label>
              {isOwner && (
                <section className="border-line mt-10 grid justify-items-start gap-1 border-t pt-4">
                  <h2>Delete organization</h2>
                  <p className="text-muted mb-2">This permanently deletes {org.name} with all its projects, boards and issues.</p>
                  <button
                    className="btn btn-danger"
                    onClick={() =>
                      confirm({
                        title: `Delete ${org.name}?`,
                        text: "You cannot undo this. Workly permanently deletes all projects, boards and issues in this organization.",
                        action: "Delete organization",
                        danger: true,
                        // This page closes as soon as the list reloads, and callbacks given to mutate() then never run.
                        onConfirm: () => remove.mutateAsync(orgId).then(() => router.push("/app/orgs"), () => {}),
                      })
                    }
                  >
                    Delete organization
                  </button>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
