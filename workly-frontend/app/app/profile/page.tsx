"use client";

import { useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { userApi, authApi, setAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/shell/page-header";
import { Section } from "@/components/ui/pieces";

export default function ProfilePage() {
  const { user, refreshUser, logout } = useAuth();
  const client = useQueryClient();
  const [name, setName] = useState(user?.name ?? "");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const saved = await userApi.update({ name: name.trim(), ...(password && { password }) });
      if (saved.accessToken) setAccessToken(saved.accessToken, !sessionStorage.getItem("accessToken"));
      await Promise.all([refreshUser(), client.invalidateQueries({ queryKey: ["orgMembers"] }), client.invalidateQueries({ queryKey: ["projectMembers"] })]);
      setPassword("");
      toast("Changes saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Request failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Profile" />
      <div className="page-body">
        <div className="max-w-[520px]">
          <form className="mb-9 grid justify-items-start gap-4" onSubmit={save}>
            <label className="field w-full">
              <span>Name</span>
              <input className="input" autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field w-full">
              <span>Email</span>
              <input className="input" type="email" disabled value={user?.email ?? ""} />
              <small>You sign in with this address. You cannot change it.</small>
            </label>
            <label className="field w-full">
              <span>New password</span>
              <input className="input" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
              <small>Leave this empty to keep your current password.</small>
            </label>
            <button className="btn btn-primary" disabled={saving}>Save changes</button>
          </form>
          <Section title="Sessions">
            <button className="btn" onClick={async () => {
              try { await authApi.logoutAll(); await logout(); }
              catch { toast.error("Could not end all sessions."); }
            }}>Log out on all devices</button>
          </Section>
          <Section title="Appearance">
            <ThemePicker />
          </Section>
        </div>
      </div>
    </>
  );
}

function ThemePicker() {
  const { theme, setTheme } = useTheme();
  // The server cannot know the theme, so mark the choice only in the browser.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  return (
    <div className="segmented">
      {["light", "dark", "system"].map((value) => (
        <button key={value} className="capitalize" aria-pressed={ready && theme === value} onClick={() => setTheme(value)}>
          {value}
        </button>
      ))}
    </div>
  );
}
