"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { toleranceAction } from "./actions";

export function ToleranceForm({ cents }: { cents: number }) {
  const [state, run] = useActionState<FormState, FormData>(toleranceAction, {});
  return (
    <form action={run} className="flex flex-col gap-3" noValidate>
      <Field id="tolerance-cents" label="Tolerance in cents" hint="0 to 100" error={state.errors?.cents}>
        {(aria) => <Input {...aria} name="cents" inputMode="numeric" defaultValue={String(cents)} className="w-32" />}
      </Field>
      <SubmitButton size="sm" variant="outline" className="w-fit" pendingLabel="Saving…">
        Save tolerance
      </SubmitButton>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
    </form>
  );
}
