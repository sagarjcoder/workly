"use client";

import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

interface ModalProps {
  title: string;
  onClose: () => void;
  onSubmit?: () => void;
  /** Shown before the title, for example a project picker. */
  lead?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}

export function Modal({ title, onClose, onSubmit, lead, footer, wide, children }: ModalProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay">
          <Dialog.Content className={`dialog ${wide ? "dialog-wide" : ""}`} aria-describedby={undefined}>
            <form
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                onSubmit?.();
              }}
            >
              <div className="dialog-head">
                {lead}
                <Dialog.Title className="dialog-title">{title}</Dialog.Title>
                <Dialog.Close type="button" className="icon-btn" aria-label="Close">
                  <X size={16} />
                </Dialog.Close>
              </div>
              <div className="dialog-body">{children}</div>
              <div className="dialog-foot">{footer}</div>
            </form>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ModalActionsProps {
  submit: string;
  onCancel: () => void;
  busy?: boolean;
  danger?: boolean;
}

export const ModalActions = ({ submit, onCancel, busy, danger }: ModalActionsProps) => (
  <>
    <button type="button" className="btn" onClick={onCancel}>
      Cancel
    </button>
    <button type="submit" className={`btn ${danger ? "btn-destructive" : "btn-primary"}`} disabled={busy}>
      {submit}
    </button>
  </>
);

interface Question {
  title: string;
  text: string;
  /** Leave empty when there is nothing to do but read. */
  action?: string;
  danger?: boolean;
  onConfirm?: () => void;
}

const ConfirmContext = createContext<(question: Question) => void>(() => {});
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const close = () => setQuestion(null);
  return (
    <ConfirmContext.Provider value={setQuestion}>
      {children}
      {question && (
        <Modal
          title={question.title}
          onClose={close}
          onSubmit={() => {
            close();
            question.onConfirm?.();
          }}
          footer={
            question.action ? (
              <ModalActions submit={question.action} danger={question.danger} onCancel={close} />
            ) : (
              <button type="button" className="btn" onClick={close}>
                Close
              </button>
            )
          }
        >
          <p>{question.text}</p>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}
