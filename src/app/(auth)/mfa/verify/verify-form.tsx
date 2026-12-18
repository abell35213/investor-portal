"use client";

import { useActionState } from "react";

import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { verifyCode } from "../actions";

export function VerifyForm({ next }: { next: string | null }) {
  const [state, action] = useActionState<FormState, FormData>(verifyCode, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <Field id="code" label="6-digit code" error={state.errors?.code}>
        {(aria) => (
          <Input {...aria} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} pattern="[0-9 ]*" autoFocus required />
        )}
      </Field>
      <SubmitButton pendingLabel="Checking…">Verify</SubmitButton>
    </form>
  );
}
