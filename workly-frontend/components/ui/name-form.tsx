"use client";

import { useState } from "react";

interface NameFormProps {
  label: string;
  name: string;
  maxLength: number;
  button: string;
  busy: boolean;
  onSave: (name: string) => void;
}

export function NameForm({ label, name, maxLength, button, busy, onSave }: NameFormProps) {
  const [value, setValue] = useState(name);
  return (
    <form
      className="grid justify-items-start gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value.trim());
      }}
    >
      <label className="field w-full">
        <span>{label}</span>
        <input className="input" required minLength={2} maxLength={maxLength} value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <button className="btn btn-primary" disabled={busy || value.trim() === name}>
        {button}
      </button>
    </form>
  );
}
