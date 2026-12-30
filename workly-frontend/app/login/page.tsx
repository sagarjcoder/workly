"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useInviteReturn } from "@/hooks/use-invite-return";
import { useAuth } from "@/lib/auth";
import { AuthPage, AuthTitle, FormError, PasswordField, TextField } from "@/components/public/auth-page";

export default function LoginPage() {
  return (
    <AuthPage>
      <Suspense fallback={<div />}>
        <LoginForm />
      </Suspense>
    </AuthPage>
  );
}

function LoginForm() {
  const invite = useInviteReturn();
  const router = useRouter();
  const { login, isAuthenticated, isLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isLoading && isAuthenticated) router.replace(invite ?? "/app");
  }, [isLoading, isAuthenticated, router, invite]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(email, password, remember);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Workly could not log you in. Try again.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <AuthTitle title="Log in">{invite ? "Log in with the invited email address to answer the invitation." : "Welcome back."}</AuthTitle>
      <FormError message={error} />
      <TextField label="Email" id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <PasswordField autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <label className="row">
        <input id="remember" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Keep me logged in on this device
      </label>
      <button type="submit" className="btn btn-lg btn-primary" disabled={busy}>Log in</button>
      <p className="text-muted">
        New to Workly?{" "}
        <Link className="text-link" href={invite ? `/register?redirect=${invite}` : "/register"}>Create an account</Link>
      </p>
    </form>
  );
}
