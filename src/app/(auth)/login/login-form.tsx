"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { signIn } from "./actions";

export function LoginForm({ next }: { next: string | null }) {
  const [state, action] = useActionState<FormState, FormData>(signIn, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      {next && <input type="hidden" name="next" value={next} />}
      <Field id="email" label="Email">
        {(aria) => <Input {...aria} name="email" type="email" autoComplete="username" required />}
      </Field>
      <Field id="password" label="Password">
        {(aria) => <Input {...aria} name="password" type="password" autoComplete="current-password" required />}
      </Field>
      <SubmitButton pendingLabel="Signing in…">Sign in</SubmitButton>
    </form>
  );
}
