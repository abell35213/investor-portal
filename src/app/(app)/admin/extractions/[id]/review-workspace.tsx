"use client";

import { useActionState, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { formatCents } from "@/lib/deals/money";
import type { ExtractionFields, FieldDef, FieldValue } from "@/lib/extractions/fields";
import { displayValue, pageName, valueName } from "@/lib/extractions/form";
import type { FormState } from "@/lib/validation";

import { approveAction, rejectAction, saveFieldsAction } from "../actions";

export type CheckView = {
  name: string;
  label: string;
  passed: boolean | null;
  expected: string | null;
  actual: string | null;
  fields: string[];
};

function modelValue(def: FieldDef, f: FieldValue): string {
  if (!f) return "not found";
  if (def.kind === "cents" || def.kind === "signed_cents") return formatCents(Number(f.value));
  return String(f.value);
}

/**
 * The document on the left (large screens; a link on phones) and the fields on the right.
 * Fields named by a failing check are marked invalid with the check's message. Approve stays
 * disabled while any check fails; the database refuses it anyway.
 */
export function ReviewWorkspace({
  extractionId,
  documentId,
  fileName,
  defs,
  fields,
  modelFields,
  checks,
  failedCount,
  reviewing,
  needsFlagReview,
}: {
  extractionId: string;
  documentId: string;
  fileName: string;
  defs: FieldDef[];
  fields: ExtractionFields;
  modelFields: ExtractionFields;
  checks: CheckView[];
  failedCount: number;
  reviewing: boolean;
  needsFlagReview: boolean;
}) {
  const [page, setPage] = useState<number | null>(null);
  const [saveState, save] = useActionState<FormState, FormData>(saveFieldsAction.bind(null, extractionId), {});
  const [approveState, approve] = useActionState<FormState, FormData>(approveAction.bind(null, extractionId), {});
  const [rejectState, reject] = useActionState<FormState, FormData>(rejectAction.bind(null, extractionId), {});
  const fileUrl = `/api/documents/${documentId}/download?inline=1`;
  const failing = checks.filter((c) => c.passed === false);
  const notChecked = checks.filter((c) => c.passed === null);
  const errorsFor = (key: string) => {
    const messages = failing.filter((c) => c.fields.includes(key)).map((c) => `Fails: ${c.label}.`);
    const formError = saveState.errors?.[valueName(key)] ?? saveState.errors?.[pageName(key)];
    if (formError) messages.unshift(formError);
    return messages.length ? messages.join(" ") : undefined;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="document-title" className="flex flex-col gap-3 lg:sticky lg:top-4 lg:self-start">
        <h2 id="document-title" className="text-lg font-semibold">
          Document
        </h2>
        <a href={fileUrl} target="_blank" rel="noreferrer" className="min-h-6 text-sm underline underline-offset-4">
          Open {fileName} in a new tab
        </a>
        <iframe
          key={page ?? 0}
          title={`Document: ${fileName}${page ? `, page ${page}` : ""}`}
          src={page ? `${fileUrl}#page=${page}` : fileUrl}
          className="hidden h-[80vh] w-full rounded-md border lg:block"
        />
      </section>

      <div className="flex flex-col gap-6">
        <Card aria-labelledby="checks-title">
          <CardHeader>
            <CardTitle id="checks-title">Checks</CardTitle>
            <CardDescription>
              {failedCount > 0
                ? `${failedCount === 1 ? "1 check fails" : `${failedCount} checks fail`}. Correct the highlighted fields, then save to check again.`
                : "Every check passes."}
            </CardDescription>
          </CardHeader>
          <ul className="flex flex-col gap-2 text-sm">
            {checks.map((c) => (
              <li
                key={c.name + c.fields.join()}
                className={c.passed === false ? "rounded-md border border-destructive/50 p-2 text-destructive" : "p-2"}
              >
                <span className="font-medium">{c.passed === false ? "Fails" : c.passed === null ? "Not checked" : "Passes"}:</span> {c.label}
                {c.passed === false && (c.expected || c.actual) && (
                  <span className="block">
                    Expected {c.expected ?? "a value"}, found {c.actual ?? "nothing"}.
                  </span>
                )}
                {c.passed === null && <span className="block text-muted-foreground">The deal record has no value to compare with.</span>}
              </li>
            ))}
          </ul>
          {notChecked.length > 0 && <p className="mt-2 text-sm text-muted-foreground">Not-checked items don&rsquo;t block approval.</p>}
        </Card>

        <Card aria-labelledby="fields-title">
          <CardHeader>
            <CardTitle id="fields-title">Fields</CardTitle>
            <CardDescription>Leave a value empty if the document doesn&rsquo;t show it. Amounts in dollars.</CardDescription>
          </CardHeader>
          <form action={save} className="flex flex-col gap-5" noValidate>
            {defs.map((def) => {
              const f = fields[def.key] ?? null;
              const m = modelFields[def.key] ?? null;
              const edited = JSON.stringify(f) !== JSON.stringify(m);
              const error = errorsFor(def.key);
              const hint = [def.help, edited ? `The model read: ${modelValue(def, m)}.` : null].filter(Boolean).join(" ") || undefined;
              return (
                <div key={def.key} className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-start gap-3">
                  <Field id={`f-${def.key}`} label={def.label} hint={hint} error={error}>
                    {(aria) => (
                      <Input
                        {...aria}
                        name={valueName(def.key)}
                        type={def.kind === "date" ? "date" : "text"}
                        inputMode={def.kind === "count" ? "numeric" : def.kind === "text" || def.kind === "date" ? undefined : "decimal"}
                        defaultValue={displayValue(def, f)}
                        maxLength={def.kind === "text" ? 120 : 20}
                        readOnly={!reviewing}
                      />
                    )}
                  </Field>
                  <Field id={`p-${def.key}`} label="Page" error={saveState.errors?.[pageName(def.key)] ? "Invalid" : undefined}>
                    {(aria) => (
                      <div className="flex flex-col gap-1">
                        <Input {...aria} name={pageName(def.key)} inputMode="numeric" defaultValue={f?.page ? String(f.page) : ""} readOnly={!reviewing} />
                        {f?.page ? (
                          <Button type="button" variant="outline" size="sm" className="hidden lg:inline-flex" onClick={() => setPage(f.page)}>
                            Show <span className="sr-only">page {f.page} for {def.label}</span>
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </Field>
                </div>
              );
            })}
            {reviewing && (
              <SubmitButton variant="outline" className="w-fit" pendingLabel="Checking…">
                Save and check again
              </SubmitButton>
            )}
            {saveState.message && <Alert variant={saveState.ok ? "success" : "destructive"}>{saveState.message}</Alert>}
          </form>
        </Card>

        {reviewing && (
          <Card aria-labelledby="decide-title">
            <CardHeader>
              <CardTitle id="decide-title">Approve or reject</CardTitle>
              <CardDescription>
                Approved values from investor documents become the deal&rsquo;s figures, linked to this extraction.
              </CardDescription>
            </CardHeader>
            <form action={approve} className="flex flex-col gap-3">
              {needsFlagReview && (
                <div className="flex items-start gap-3">
                  <input id="flags-reviewed" name="flagsReviewed" type="checkbox" className="mt-1 size-5 shrink-0" />
                  <label htmlFor="flags-reviewed" className="text-sm font-medium">
                    I checked the flagged pages and every value against the document.
                  </label>
                </div>
              )}
              {failedCount > 0 && (
                <p id="approve-blocked" className="text-sm text-destructive">
                  Approval is blocked while a check fails.
                </p>
              )}
              <SubmitButton
                className="w-fit"
                pendingLabel="Approving…"
                disabled={failedCount > 0}
                aria-describedby={failedCount > 0 ? "approve-blocked" : undefined}
              >
                Approve
              </SubmitButton>
              {approveState.message && <Alert variant={approveState.ok ? "success" : "destructive"}>{approveState.message}</Alert>}
            </form>
            <details className="mt-4">
              <summary className="min-h-6 cursor-pointer text-sm">Reject</summary>
              <form action={reject} className="mt-3 flex flex-col gap-3" noValidate>
                <Field id="reject-reason" label="Why?" error={rejectState.errors?.reason}>
                  {(aria) => <Textarea {...aria} name="reason" rows={3} maxLength={500} />}
                </Field>
                <SubmitButton size="sm" variant="destructive" className="w-fit" pendingLabel="Rejecting…">
                  Reject
                </SubmitButton>
                {rejectState.message && <Alert variant={rejectState.ok ? "success" : "destructive"}>{rejectState.message}</Alert>}
              </form>
            </details>
          </Card>
        )}
      </div>
    </div>
  );
}
