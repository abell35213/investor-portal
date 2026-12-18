"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { requestMember } from "./actions";

export function RequestMemberForm({ entityId, entityName }: { entityId: string; entityName: string }) {
  const [state, action] = useActionState<FormState, FormData>(requestMember.bind(null, entityId), {});
  const idp = `req-${entityId}`;
  return (
    <form action={action} className="flex flex-col gap-3" aria-label={`Ask to add someone to ${entityName}`} noValidate>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Field id={`${idp}-email`} label="Their email" error={state.errors?.email}>
          {(aria) => <Input {...aria} name="email" type="email" autoComplete="off" required />}
        </Field>
        <Field id={`${idp}-role`} label="Access" error={state.errors?.role}>
          {(aria) => (
            <NativeSelect {...aria} name="role" defaultValue="viewer">
              <option value="co_owner">Co-owner (spouse or partner on title)</option>
              <option value="viewer">Viewer (CPA or advisor, read-only)</option>
            </NativeSelect>
          )}
        </Field>
      </div>
      <SubmitButton variant="outline" pendingLabel="Sending request…">
        Ask to add this person
      </SubmitButton>
    </form>
  );
}
