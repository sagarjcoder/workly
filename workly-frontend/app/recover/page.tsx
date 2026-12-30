"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { authApi, setAccessToken } from "@/lib/api";
import { AuthPage, AuthTitle, FormError, PasswordField, TextField } from "@/components/public/auth-page";

export default function RecoverPage() {
  const [step, setStep] = useState(0);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      if (!step) {
        await authApi.code(email, "reset");
      } else {
        await authApi.reset(email, String(fields.get("code")), String(fields.get("password")));
        setAccessToken(null);
      }
      setStep(step + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthPage>
      {step === 2 ? (
        <AuthTitle title="Password updated">Your previous sessions have ended. <a className="text-link" href="/login">Log in</a></AuthTitle>
      ) : (
        <form onSubmit={submit}>
          <AuthTitle title="Reset password">
            {step ? "If the address belongs to an account, check your email for a code. It expires in 15 minutes." : "Request a code from your Workly server."}
          </AuthTitle>
          <FormError message={error} />
          <TextField type="email" label="Email" readOnly={step === 1} value={email} autoComplete="email" onChange={e => setEmail(e.target.value)} />
          {step === 1 && <>
            <TextField label="Reset code" name="code" autoComplete="one-time-code" />
            <PasswordField name="password" autoComplete="new-password" minLength={8} maxLength={72} note="Use a new password with at least 8 characters." />
            <button className="text-link" type="button" onClick={() => setStep(0)}>Request another code</button>
          </>}
          <button className="btn btn-lg btn-primary" disabled={busy}>{step ? "Save password" : "Send reset code"}</button>
          <Link className="text-link" href="/login">Back to login</Link>
        </form>
      )}
    </AuthPage>
  );
}
