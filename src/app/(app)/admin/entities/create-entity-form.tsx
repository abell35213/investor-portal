"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { ENTITY_TYPE_LABEL, ENTITY_TYPES } from "@/lib/auth/roles";
import type { FormState } from "@/lib/validation";

import { createEntity } from "../actions";

export function CreateEntityForm() {
  const [state, action] = useActionState<FormState, FormData>(createEntity, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <Field id="legalName" label="Legal name" error={e.legalName}>
        {(aria) => <Input {...aria} name="legalName" required />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="type" label="Type" error={e.type}>
          {(aria) => (
            <NativeSelect {...aria} name="type" defaultValue="llc">
              {ENTITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ENTITY_TYPE_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id="state" label="State" error={e.state}>
          {(aria) => <Input {...aria} name="state" maxLength={2} defaultValue="AL" autoCapitalize="characters" required />}
        </Field>
        <Field id="einLast4" label="EIN, last 4 digits" hint="Never enter the full EIN." error={e.einLast4}>
          {(aria) => <Input {...aria} name="einLast4" inputMode="numeric" maxLength={4} autoComplete="off" />}
        </Field>
      </div>
      <SubmitButton className="sm:self-start" pendingLabel="Creating…">
        Create entity
      </SubmitButton>
    </form>
  );
}
