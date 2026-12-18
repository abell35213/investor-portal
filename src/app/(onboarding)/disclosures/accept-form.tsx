"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Disclosure } from "@/lib/disclosures";
import type { FormState } from "@/lib/validation";

import { acceptDisclosuresAction } from "./actions";

export function AcceptDisclosuresForm({ disclosures }: { disclosures: Disclosure[] }) {
  const [state, action] = useActionState<FormState, FormData>(acceptDisclosuresAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <ol className="flex flex-col gap-4">
        {disclosures.map((d, i) => (
          <li key={d.key} className="flex flex-col gap-3 rounded-lg border p-4">
            <input type="hidden" name="shown" value={`${d.key}@${d.version}`} />
            <h2 id={`${d.key}-title`} className="text-lg font-semibold">
              {i + 1}. {d.title}
            </h2>
            <p id={`${d.key}-body`} className="text-sm leading-relaxed">
              {d.body}
            </p>
            <div className="flex items-start gap-2">
              <input
                id={`accept-${d.key}`}
                name={`accept:${d.key}`}
                type="checkbox"
                className="mt-1 size-5 shrink-0"
                aria-describedby={[`${d.key}-body`, e[d.key] ? `${d.key}-error` : ""].filter(Boolean).join(" ")}
                aria-invalid={e[d.key] ? true : undefined}
              />
              <label htmlFor={`accept-${d.key}`} className="text-sm font-medium">
                I have read and accept: {d.title}
              </label>
            </div>
            {e[d.key] && (
              <p id={`${d.key}-error`} className="text-sm text-destructive">
                {e[d.key]}
              </p>
            )}
          </li>
        ))}
      </ol>
      <SubmitButton className="w-full sm:w-fit" pendingLabel="Saving…">
        Accept and continue
      </SubmitButton>
    </form>
  );
}
