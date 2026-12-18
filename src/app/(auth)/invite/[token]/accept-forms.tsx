"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { acceptAsExistingUser, acceptAsNewUser } from "./actions";

export function NewAccountForm({ token, email }: { token: string; email: string }) {
  const [state, action] = useActionState<FormState, FormData>(acceptAsNewUser.bind(null, token), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <Field id="email" label="Email">
        {(aria) => <Input {...aria} value={email} readOnly autoComplete="username" />}
      </Field>
      <Field id="fullName" label="Full name" error={e.fullName}>
        {(aria) => <Input {...aria} name="fullName" autoComplete="name" required />}
      </Field>
      <Field id="phone" label="Phone (optional)" hint="We call this number to confirm it's you if you ever lose your authenticator." error={e.phone}>
        {(aria) => <Input {...aria} name="phone" type="tel" autoComplete="tel" />}
      </Field>
      <Field id="password" label="Password" hint="At least 12 characters, with an uppercase letter, a lowercase letter and a number." error={e.password}>
        {(aria) => <Input {...aria} name="password" type="password" autoComplete="new-password" required />}
      </Field>
      <Field id="confirm" label="Confirm password" error={e.confirm}>
        {(aria) => <Input {...aria} name="confirm" type="password" autoComplete="new-password" required />}
      </Field>
      <SubmitButton pendingLabel="Creating your account…">Create account</SubmitButton>
    </form>
  );
}

export function ExistingAccountForm({ token }: { token: string }) {
  const [state, action] = useActionState<FormState, FormData>(() => acceptAsExistingUser(token), {});
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <SubmitButton pendingLabel="Accepting…">Accept invitation</SubmitButton>
    </form>
  );
}
