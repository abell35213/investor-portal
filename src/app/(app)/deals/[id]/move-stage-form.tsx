"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { DEAL_STAGES, STAGE_LABEL, type DealStage } from "@/lib/deals/stages";
import type { FormState } from "@/lib/validation";

import { moveDealStage } from "./actions";

export function MoveStageForm({ dealId, stage }: { dealId: string; stage: DealStage }) {
  const [state, action] = useActionState<FormState, FormData>(moveDealStage.bind(null, dealId), {});
  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <Field id="stage" label="Stage" error={state.errors?.stage} className="sm:min-w-60">
        {(aria) => (
          <NativeSelect {...aria} name="stage" defaultValue={stage}>
            {DEAL_STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <SubmitButton pendingLabel="Moving…">Move deal</SubmitButton>
      {state.message && (
        <Alert variant={state.ok ? "success" : "destructive"} className="sm:w-auto">
          {state.message}
        </Alert>
      )}
    </form>
  );
}
