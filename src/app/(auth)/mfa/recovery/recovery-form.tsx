"use client";

import { useActionState } from "react";

import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { redeemRecoveryCode } from "../actions";

export function RecoveryForm() {
  const [state, action] = useActionState<FormState, FormData>(redeemRecoveryCode, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field id="code" label="Recovery code" hint="Like K4M9X-7QP2A. Letter case and dashes don't matter." error={state.errors?.code}>
        {(aria) => <Input {...aria} name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} required />}
      </Field>
      <SubmitButton pendingLabel="Checking…">Use recovery code</SubmitButton>
    </form>
  );
}
