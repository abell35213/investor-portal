"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { createProperty } from "../deals/actions";

export function CreatePropertyForm() {
  const [state, action] = useActionState<FormState, FormData>(createProperty, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <Field id="addressLine1" label="Street address" error={e.addressLine1}>
        {(aria) => <Input {...aria} name="addressLine1" autoComplete="off" required />}
      </Field>
      <Field id="addressLine2" label="Unit (optional)" error={e.addressLine2}>
        {(aria) => <Input {...aria} name="addressLine2" autoComplete="off" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field id="city" label="City" error={e.city} className="sm:col-span-2">
          {(aria) => <Input {...aria} name="city" required />}
        </Field>
        <Field id="state" label="State" error={e.state}>
          {(aria) => (
            <NativeSelect {...aria} name="state" defaultValue="AL">
              <option value="AL">Alabama</option>
              <option value="MS">Mississippi</option>
            </NativeSelect>
          )}
        </Field>
        <Field id="postalCode" label="ZIP code" error={e.postalCode}>
          {(aria) => <Input {...aria} name="postalCode" inputMode="numeric" maxLength={10} required />}
        </Field>
      </div>
      <Field id="county" label="County (optional)" error={e.county}>
        {(aria) => <Input {...aria} name="county" />}
      </Field>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field id="beds" label="Beds" error={e.beds}>
          {(aria) => <Input {...aria} name="beds" inputMode="numeric" />}
        </Field>
        <Field id="baths" label="Baths" error={e.baths}>
          {(aria) => <Input {...aria} name="baths" inputMode="decimal" />}
        </Field>
        <Field id="sqft" label="Square feet" error={e.sqft}>
          {(aria) => <Input {...aria} name="sqft" inputMode="numeric" />}
        </Field>
        <Field id="yearBuilt" label="Year built" error={e.yearBuilt}>
          {(aria) => <Input {...aria} name="yearBuilt" inputMode="numeric" maxLength={4} />}
        </Field>
      </div>
      <SubmitButton className="sm:self-start" pendingLabel="Adding…">
        Add property
      </SubmitButton>
    </form>
  );
}
