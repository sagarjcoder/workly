"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useCreateInvite } from "@/hooks/use-queries";
import { Modal, ModalActions } from "@/components/ui/modal";
import { useWorkspace } from "@/components/workspace";

/** Creates an invite, then shows its link. The API returns the link only this one time. */
export function InviteDialog({ onClose }: { onClose: () => void }) {
  const { orgId, org } = useWorkspace();
  const create = useCreateInvite();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("MEMBER");
  const [link, setLink] = useState("");

  const copy = () =>
    navigator.clipboard
      ? navigator.clipboard.writeText(link).then(() => toast("Invite link copied"), () => toast.error("Your browser blocked the clipboard. Copy the link by hand."))
      : toast.error("Your browser allows copying only on HTTPS. Copy the link by hand.");

  if (link) {
    return (
      <Modal
        title="Share this invite link"
        onClose={onClose}
        onSubmit={onClose}
        footer={
          <>
            <button type="button" className="btn" onClick={copy}>Copy link</button>
            <button className="btn btn-primary">Done</button>
          </>
        }
      >
        <p>
          Send this link to {email}. Workly does not send email, and it shows the link only once. This person also sees
          the invitation in their Inbox after they sign in.
        </p>
        <input className="input" aria-label="Invite link" readOnly autoFocus value={link} onFocus={(e) => e.target.select()} />
      </Modal>
    );
  }
  return (
    <Modal
      title={`Invite to ${org?.name}`}
      onClose={onClose}
      onSubmit={() =>
        create.mutate({ orgId, email: email.trim(), role }, { onSuccess: (invite) => setLink(`${window.location.origin}/invite/${invite.token}`) })
      }
      footer={<ModalActions submit="Create invite" busy={create.isPending} onCancel={onClose} />}
    >
      <label className="field">
        <span>Email</span>
        <input className="input" type="email" autoFocus required maxLength={180} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="field">
        <span>Role</span>
        <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="MEMBER">Member</option>
          <option value="ADMIN">Admin</option>
        </select>
        <small>Admins create projects and manage people. Members work in the projects that you add them to.</small>
      </label>
    </Modal>
  );
}
