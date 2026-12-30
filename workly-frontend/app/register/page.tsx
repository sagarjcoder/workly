"use client";

import { authApi } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Suspense, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useInviteReturn } from "@/hooks/use-invite-return";
import { useAuth } from "@/lib/auth";
import { AuthPage, AuthTitle, FormError, PasswordField, TextField } from "@/components/public/auth-page";

export default function RegisterPage() {
  return (
    <AuthPage>
      <Suspense fallback={<div />}>
        <RegisterForm />
      </Suspense>
    </AuthPage>
  );
}

function RegisterForm() {
  const invite = useInviteReturn();
  const { data: options, isError } = useQuery({ queryKey: ["auth-options"], queryFn: authApi.options });
  const router = useRouter();
  const { register, isAuthenticated, isLoading } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", password: "", company: "" });
  const [code, setCode] = useState("");
  const [sent, setSent] = useState("");
  const token = invite?.split("/").pop();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = (id: keyof typeof form) => ({
    id,
    value: form[id],
    onChange: (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [id]: e.target.value }),
  });

  useEffect(() => {
    if (!isLoading && isAuthenticated) router.replace(invite ?? "/app");
  }, [isLoading, isAuthenticated, router, invite]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (options?.email && sent !== form.email) {
        await authApi.code(form.email, "signup", token);
        setSent(form.email);
        setCode("");
        setBusy(false);
        return;
      }
      await register(form.name.trim(), form.email, form.password, form.company.trim(), token, code);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Workly could not create your account. Try again.");
      setBusy(false);
    }
  };

  if (!options) return <p role="status">{isError ? "Could not load registration settings. Refresh to try again." : "Loading…"}</p>;
  if (options.registration === "closed" || (options.registration === "invite" && !invite)) {
    return <AuthTitle title={options.registration === "closed" ? "Registration is closed" : "Invitation required"}>
      Contact your workspace administrator for access. <Link className="text-link" href="/login">Log in</Link>
    </AuthTitle>;
  }
  const verifying = options.email && !!sent && sent === form.email;
  return (
    <form onSubmit={submit}>
      <AuthTitle title="Create your account">You also create your first organization here.</AuthTitle>
      <FormError message={error} />
      <TextField label="Name" autoComplete="name" minLength={2} maxLength={80} {...field("name")} />
      <TextField label="Work email" type="email" autoComplete="email" maxLength={180} {...field("email")} />
      <PasswordField autoComplete="new-password" minLength={8} maxLength={72} note="Use at least 8 characters." {...field("password")} />
      <TextField
        label="Organization name"
        autoComplete="organization"
        minLength={2}
        maxLength={80}
        note={invite ? "Your own workspace. You join the organization that invited you next." : "You can invite your team after this step."}
        {...field("company")}
      />
      {verifying && <>
        <TextField label="Verification code" autoComplete="one-time-code" note="Enter the code from your email within 15 minutes." value={code} onChange={e => setCode(e.target.value)} />
        <button className="text-link" type="button" onClick={() => setSent("")}>Request another code</button>
      </>}
      <button type="submit" className="btn btn-lg btn-primary" disabled={busy}>{options.email && !verifying ? "Send verification code" : "Create account"}</button>
      <p className="text-muted">
        Already have an account?{" "}
        <Link className="text-link" href={invite ? `/login?redirect=${invite}` : "/login"}>Log in</Link>
      </p>
    </form>
  );
}
