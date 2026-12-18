"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

import { inviteInvestor, inviteStaff } from "../actions";

export function InviteStaffForm() {
  const [state, action] = useActionState<FormState, FormData>(inviteStaff, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate aria-label="Invite staff">
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <Field id="staff-email" label="Email" error={state.errors?.email}>
        {(aria) => <Input {...aria} name="email" type="email" autoComplete="off" required />}
      </Field>
      <Field id="staff-role" label="Role" error={state.errors?.role}>
        {(aria) => (
          <NativeSelect {...aria} name="role" defaultValue="agent">
            <option value="agent">Agent</option>
            <option value="crew">Crew</option>
            <option value="admin">Admin</option>
          </NativeSelect>
        )}
      </Field>
      <SubmitButton className="sm:self-start" pendingLabel="Sending…">
        Send staff invitation
      </SubmitButton>
    </form>
  );
}

export function InviteInvestorForm({ entities }: { entities: { id: string; legal_name: string }[] }) {
  const [state, action] = useActionState<FormState, FormData>(inviteInvestor, {});
  if (entities.length === 0) return <p className="text-sm text-muted-foreground">Create an investing entity first.</p>;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate aria-label="Invite an investor">
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <Field id="investor-email" label="Email" error={state.errors?.email}>
        {(aria) => <Input {...aria} name="email" type="email" autoComplete="off" required />}
      </Field>
      <Field id="investor-entity" label="Investing entity" error={state.errors?.entityId}>
        {(aria) => (
          <NativeSelect {...aria} name="entityId">
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.legal_name}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field id="investor-role" label="Access" error={state.errors?.entityRole}>
        {(aria) => (
          <NativeSelect {...aria} name="entityRole" defaultValue="owner">
            <option value="owner">Owner (signs for the entity)</option>
            <option value="co_owner">Co-owner</option>
            <option value="viewer">Viewer (read-only)</option>
          </NativeSelect>
        )}
      </Field>
      <SubmitButton className="sm:self-start" pendingLabel="Sending…">
        Send investor invitation
      </SubmitButton>
    </form>
  );
}
