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
  const [template, setTemplate] = useState("");
  const [name, setName] = useState("");
  return (
    <Modal
      title="New project"
      onClose={onClose}
      onSubmit={() =>
        create.mutate(
          { orgId, name: name.trim(), template },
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
      <label className="field">Project template
        <select className="input" value={template} onChange={(e) => setTemplate(e.target.value)}>
          <option value="">Blank board</option>
          <option value="launch">Product launch</option>
          <option value="operations">Weekly operations</option>
          <option value="onboarding">Employee onboarding</option>
          <option value="demo">Demo · populated board</option>
        </select>
      </label>
      {template && <p className="text-muted">Adds starter issues assigned to you with sample dates and estimates.</p>}
      <p className="text-muted">
        The project starts with four columns: To Do, In Progress, In Review and Done. You can change them on the board.
      </p>
    </Modal>
  );
}
