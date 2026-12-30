"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCreateProject } from "@/hooks/use-queries";
import { Modal, ModalActions } from "@/components/ui/modal";
import { useWorkspace } from "@/components/workspace";

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const { orgId } = useWorkspace();
  const router = useRouter();
  const create = useCreateProject();
  const [name, setName] = useState("");
  return (
    <Modal
      title="New project"
      onClose={onClose}
      onSubmit={() =>
        create.mutate(
          { orgId, name: name.trim() },
          {
            onSuccess: (project) => {
              onClose();
              router.push(`/app/orgs/${orgId}/projects/${project.id}/board`);
            },
          }
        )
      }
      footer={<ModalActions submit="Create project" busy={create.isPending} onCancel={onClose} />}
    >
      <label className="field">
        <span>Project name</span>
        <input className="input" autoFocus required minLength={2} maxLength={120} placeholder="Website refresh" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="text-muted">
        The project starts with four columns: To Do, In Progress, In Review and Done. You can change them on the board.
      </p>
    </Modal>
  );
}
