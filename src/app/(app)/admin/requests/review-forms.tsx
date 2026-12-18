"use client";

import { useActionState } from "react";

import { ActionButton } from "@/components/action-form";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { REJECT_REASON_LABEL, REJECT_REASONS } from "@/lib/documents/types";
import type { FormState } from "@/lib/validation";

import { approveRequestAction, rejectRequestAction } from "../documents/actions";

export function ReviewForms({ requestId }: { requestId: string }) {
  const [state, reject] = useActionState<FormState, FormData>(rejectRequestAction.bind(null, requestId), {});
  const e = state.errors ?? {};
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <ActionButton action={approveRequestAction.bind(null, requestId)} label="Approve" pendingLabel="Approving…" variant="default" />
      <details className="flex-1">
        <summary className="min-h-6 cursor-pointer text-sm">Reject with a reason</summary>
        <form action={reject} className="mt-3 flex flex-col gap-3" noValidate>
          <Field id={`reason-${requestId}`} label="Reason" error={e.reason}>
            {(aria) => (
              <NativeSelect {...aria} name="reason" defaultValue="">
                <option value="" disabled>
                  Choose a reason
                </option>
                {REJECT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {REJECT_REASON_LABEL[r]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field id={`note-${requestId}`} label="What should the investor fix?" error={e.note}>
            {(aria) => <Textarea {...aria} name="note" rows={3} maxLength={2000} />}
          </Field>
          <SubmitButton size="sm" variant="destructive" className="w-fit" pendingLabel="Rejecting…">
            Reject
          </SubmitButton>
          {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
        </form>
      </details>
    </div>
  );
}
