"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import type { FormState } from "@/lib/validation";

import { deactivate, resetMfa } from "../../actions";

export function DeactivateForm({ userId, name }: { userId: string; name: string }) {
  const [state, action] = useActionState<FormState, FormData>(deactivate.bind(null, userId), {});
  if (state.ok) return <Alert variant="success">{state.message}</Alert>;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <Field id="reason" label="Reason (kept in the audit log)">
        {(aria) => <Input {...aria} name="reason" maxLength={500} />}
      </Field>
      <label className="flex min-h-6 items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" value="yes" className="mt-0.5 size-5" aria-describedby={state.errors?.confirm ? "confirm-error" : undefined} />
        <span>Deactivate {name}: block sign-in and end every session now. Their records are kept.</span>
      </label>
      {state.errors?.confirm && <p id="confirm-error" className="text-sm text-destructive">{state.errors.confirm}</p>}
      <SubmitButton variant="destructive" pendingLabel="Deactivating…">
        Deactivate user
      </SubmitButton>
    </form>
  );
}

export function ResetMfaForm({ userId, phone }: { userId: string; phone: string | null }) {
  const [state, action] = useActionState<FormState, FormData>(resetMfa.bind(null, userId), {});
  if (state.ok) return <Alert variant="success">{state.message}</Alert>;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <p className="text-sm">
        Call the number on file{phone ? ` (${phone})` : ""} (not a number the caller gives you) and confirm who they are before resetting.
      </p>
      <label className="flex min-h-6 items-start gap-2 text-sm">
        <input type="checkbox" name="phoneVerified" value="yes" className="mt-0.5 size-5" aria-describedby={state.errors?.phoneVerified ? "phoneVerified-error" : undefined} />
        <span>I verified this person&apos;s identity by phone at the number on file.</span>
      </label>
      {state.errors?.phoneVerified && (
        <p id="phoneVerified-error" className="text-sm text-destructive">
          {state.errors.phoneVerified}
        </p>
      )}
      <Field id="note" label="How identity was verified" error={state.errors?.note}>
        {(aria) => <Textarea {...aria} name="note" maxLength={1000} required />}
      </Field>
      <SubmitButton variant="destructive" pendingLabel="Resetting…">
        Reset two-factor
      </SubmitButton>
    </form>
  );
}
