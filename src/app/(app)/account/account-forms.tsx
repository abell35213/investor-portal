"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { regenerateRecoveryCodes, signOutEverywhere, updateProfile, type CodesResult } from "./actions";

export function ProfileForm({ fullName, phone }: { fullName: string; phone: string | null }) {
  const [state, action] = useActionState<FormState, FormData>(updateProfile, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <Field id="fullName" label="Full name" error={state.errors?.fullName}>
        {(aria) => <Input {...aria} name="fullName" defaultValue={fullName} autoComplete="name" required />}
      </Field>
      <Field id="phone" label="Phone" hint="Used to confirm it's you if you lose your authenticator." error={state.errors?.phone}>
        {(aria) => <Input {...aria} name="phone" type="tel" defaultValue={phone ?? ""} autoComplete="tel" />}
      </Field>
      <SubmitButton className="sm:self-start" pendingLabel="Saving…">
        Save
      </SubmitButton>
    </form>
  );
}

export function SignOutEverywhereForm() {
  return (
    <form action={signOutEverywhere}>
      <SubmitButton variant="destructive" pendingLabel="Signing out…">
        Sign out of all devices
      </SubmitButton>
    </form>
  );
}

export function RegenerateCodesForm() {
  const [state, action] = useActionState<CodesResult, FormData>(() => regenerateRecoveryCodes(), {});
  if (state.codes) {
    return (
      <div className="flex flex-col gap-3">
        <Alert variant="success">New recovery codes. Your old codes no longer work. This is the only time these are shown.</Alert>
        <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-md bg-muted p-4 font-mono text-sm">
          {state.codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <form action={action}>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <SubmitButton variant="outline" pendingLabel="Generating…">
        Generate new recovery codes
      </SubmitButton>
    </form>
  );
}
