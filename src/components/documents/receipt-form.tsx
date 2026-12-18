"use client";

import { useActionState } from "react";

import { signReceiptAction } from "@/app/(app)/documents/actions";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

/** Signed acknowledgment of receipt of the estimated closing statement: typed name and a confirmation. */
export function ReceiptForm({ documentId, version }: { documentId: string; version: number }) {
  const [state, action] = useActionState<FormState, FormData>(signReceiptAction.bind(null, documentId), {});
  const e = state.errors ?? {};
  if (state.ok) return <Alert variant="success">{state.message}</Alert>;
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <div className="flex items-start gap-2">
        <input
          id={`confirm-${documentId}`}
          name="confirm"
          type="checkbox"
          className="mt-1 size-5"
          aria-describedby={e.confirm ? `confirm-${documentId}-error` : undefined}
          aria-invalid={e.confirm ? true : undefined}
        />
        <label htmlFor={`confirm-${documentId}`} className="text-sm">
          I received and reviewed version {version} of the estimated closing statement for this purchase.
        </label>
      </div>
      {e.confirm && (
        <p id={`confirm-${documentId}-error`} className="text-sm text-destructive">
          {e.confirm}
        </p>
      )}
      <Field id={`signature-${documentId}`} label="Type your full name to sign" error={e.signatureName}>
        {(aria) => <Input {...aria} name="signatureName" autoComplete="name" />}
      </Field>
      <SubmitButton size="sm" className="w-fit" pendingLabel="Signing…">
        Sign receipt
      </SubmitButton>
      {state.message && !state.ok && <Alert variant="destructive">{state.message}</Alert>}
    </form>
  );
}
