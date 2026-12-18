"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { DEAL_STAGES, STAGE_LABEL } from "@/lib/deals/stages";
import type { FormState } from "@/lib/validation";

import { createDeal } from "../actions";

export function CreateDealForm({
  properties,
  entities,
  defaultPropertyId,
}: {
  properties: { id: string; label: string }[];
  entities: { id: string; label: string }[];
  defaultPropertyId?: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(createDeal, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <Field id="propertyId" label="Property" error={e.propertyId}>
        {(aria) => (
          <NativeSelect {...aria} name="propertyId" defaultValue={defaultPropertyId ?? ""} required>
            <option value="">Choose a property</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field id="entityId" label="Investing entity" hint="The entity that is buying. Its members see this deal." error={e.entityId}>
        {(aria) => (
          <NativeSelect {...aria} name="entityId" defaultValue="" required>
            <option value="">Choose an entity</option>
            {entities.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="stage" label="Starting stage" error={e.stage}>
          {(aria) => (
            <NativeSelect {...aria} name="stage" defaultValue="reserved">
              {DEAL_STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id="reservedOn" label="Reserved on" error={e.reservedOn}>
          {(aria) => <Input {...aria} name="reservedOn" type="date" />}
        </Field>
        <Field id="contractPrice" label="Contract price (optional)" hint="What the investor pays. Shown to the investor." error={e.contractPrice}>
          {(aria) => <Input {...aria} name="contractPrice" inputMode="decimal" placeholder="165,000" />}
        </Field>
        <Field id="targetCloseDate" label="Target closing date" error={e.targetCloseDate}>
          {(aria) => <Input {...aria} name="targetCloseDate" type="date" />}
        </Field>
      </div>
      <SubmitButton className="sm:self-start" pendingLabel="Creating…">
        Create deal
      </SubmitButton>
    </form>
  );
}
