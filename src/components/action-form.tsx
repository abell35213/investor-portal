"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/validation";

/** A one-button form for a bound server action (approve, revoke, remove…). */
export function ActionButton({
  action,
  label,
  pendingLabel,
  variant = "outline",
}: {
  action: () => Promise<FormState>;
  label: string;
  pendingLabel?: string;
  variant?: "outline" | "destructive" | "default";
}) {
  const [state, run] = useActionState<FormState, FormData>(() => action(), {});
  return (
    <form action={run} className="flex flex-col gap-2">
      <SubmitButton size="sm" variant={variant} pendingLabel={pendingLabel}>
        {label}
      </SubmitButton>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
    </form>
  );
}
