"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { DOCUMENT_TYPE_LABEL, isSensitiveDocumentType, REDACTION_INSTRUCTIONS, type DocumentType } from "@/lib/documents/types";
import type { FormState } from "@/lib/validation";

/** Staff ask an entity for a document, with optional instructions and a due date. */
export function RequestDocumentForm({
  action,
  docTypes,
  entities,
  idPrefix,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  docTypes: readonly DocumentType[];
  /** Choose the entity (entity-level requests); omitted when the action is bound to a deal. */
  entities?: { id: string; name: string }[];
  idPrefix: string;
}) {
  const [state, run] = useActionState<FormState, FormData>(action, {});
  const e = state.errors ?? {};
  return (
    <form action={run} className="flex flex-col gap-4" noValidate>
      {entities && (
        <Field id={`${idPrefix}-entity`} label="Investing entity" error={e.entityId}>
          {(aria) => (
            <NativeSelect {...aria} name="entityId" defaultValue="">
              <option value="" disabled>
                Choose an entity
              </option>
              {entities.map((en) => (
                <option key={en.id} value={en.id}>
                  {en.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      )}
      {entities && <input type="hidden" name="dealId" value="" />}
      <Field id={`${idPrefix}-type`} label="Document" error={e.docType}>
        {(aria) => (
          <NativeSelect {...aria} name="docType" defaultValue={docTypes[0]}>
            {docTypes.map((t) => (
              <option key={t} value={t}>
                {DOCUMENT_TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field
        id={`${idPrefix}-instructions`}
        label="Instructions (optional)"
        hint={docTypes.some(isSensitiveDocumentType) ? `For a W-9 or proof of funds the investor also sees: "${REDACTION_INSTRUCTIONS}"` : undefined}
        error={e.instructions}
      >
        {(aria) => <Textarea {...aria} name="instructions" rows={3} maxLength={2000} />}
      </Field>
      <Field id={`${idPrefix}-due`} label="Due date (optional)" hint="Reminders go out on this date and every 3 days after." error={e.dueOn}>
        {(aria) => <Input {...aria} type="date" name="dueOn" />}
      </Field>
      <SubmitButton size="sm" className="w-fit" pendingLabel="Requesting…">
        Request document
      </SubmitButton>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
    </form>
  );
}
