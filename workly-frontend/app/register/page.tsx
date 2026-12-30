"use client";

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
  const router = useRouter();
  const { register, isAuthenticated, isLoading } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", password: "", company: "" });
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
      await register(form.name.trim(), form.email, form.password, form.company.trim());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Workly could not create your account. Try again.");
      setBusy(false);
    }
  };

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
      <button type="submit" className="btn btn-lg btn-primary" disabled={busy}>Create account</button>
      <p className="text-muted">
        Already have an account?{" "}
        <Link className="text-link" href={invite ? `/login?redirect=${invite}` : "/login"}>Log in</Link>
      </p>
    </form>
  );
}
