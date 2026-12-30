"use client";

import Link from "next/link";
import { useState, type ComponentProps, type ReactNode } from "react";
import { BoardPreview } from "@/components/public/board-preview";

export const AuthPage = ({ children }: { children: ReactNode }) => (
  <main className="auth">
    <div className="auth-form">
      <Link href="/" className="row text-base font-bold">
        <span className="brand-mark bg-ink text-white">W</span>
        Workly
      </Link>
      {children}
    </div>
    <div className="auth-aside">
      <p className="max-w-[24ch] text-xl leading-snug font-medium">See what is due, who has it and what is blocked.</p>
      <BoardPreview />
    </div>
  </main>
);

export const AuthTitle = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h1>{title}</h1>
    <p className="text-muted mt-1 text-[15px]">{children}</p>
  </div>
);

export const FormError = ({ message }: { message: string }) =>
  message && (
    <p role="alert" className="text-danger rounded-md bg-[var(--red-soft)] px-3 py-2">
      {message}
    </p>
  );

export function TextField({ label, note, ...input }: { label: string; note?: string } & ComponentProps<"input">) {
  return (
    <label className="field">
      <span>{label}</span>
      <input className="input" required {...input} />
      {note && <small>{note}</small>}
    </label>
  );
}

export function PasswordField({ note, ...input }: { note?: string } & ComponentProps<"input">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <span className="row">
        <label htmlFor="password" className="flex-1">Password</label>
        <button type="button" className="text-link font-normal" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>
          {visible ? "Hide" : "Show"}
        </button>
      </span>
      <input id="password" className="input" required type={visible ? "text" : "password"} {...input} />
      {note && <small>{note}</small>}
    </div>
  );
}
