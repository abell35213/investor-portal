"use client";

import { useActionState, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { PHASE_LABEL, PHOTO_PHASES, type PhotoPhase } from "@/lib/photos/sizing";
import { PROPERTY_SYSTEMS, SCOPE_STATUS_LABEL, SCOPE_STATUSES, SYSTEM_LABEL, type PropertySystem, type ScopeStatus } from "@/lib/renovation/display";
import type { FormState } from "@/lib/validation";

import { pairPhotosAction, relabelPhotoAction, saveScopeItem, saveSystem } from "./actions";

function Result({ state }: { state: FormState }) {
  return state.message ? <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert> : null;
}

export type ScopeFormValues = {
  room: string;
  category: string;
  description: string;
  status: ScopeStatus;
  warrantyMonths: string;
  plannedCost: string;
  sortOrder: string;
};

/** Add (no id) or edit a work item, including its planned cost (admin only, never shown to anyone else). */
export function ScopeItemForm({
  dealId,
  propertyId,
  scopeItemId = null,
  values,
  idPrefix,
}: {
  dealId: string;
  propertyId: string;
  scopeItemId?: string | null;
  values?: ScopeFormValues;
  idPrefix: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveScopeItem.bind(null, dealId, propertyId, scopeItemId), {});
  const e = state.errors ?? {};
  const v = values ?? { room: "", category: "", description: "", status: "planned", warrantyMonths: "", plannedCost: "", sortOrder: "" };
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Result state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-room`} label="Room" error={e.room}>
          {(aria) => <Input {...aria} name="room" defaultValue={v.room} maxLength={80} />}
        </Field>
        <Field id={`${idPrefix}-category`} label="Category" hint="Like Cabinets, Flooring or Roof." error={e.category}>
          {(aria) => <Input {...aria} name="category" defaultValue={v.category} maxLength={80} />}
        </Field>
        <Field id={`${idPrefix}-description`} label="Work" className="sm:col-span-2" error={e.description}>
          {(aria) => <Textarea {...aria} name="description" defaultValue={v.description} maxLength={1000} rows={2} />}
        </Field>
        <Field id={`${idPrefix}-status`} label="Status" error={e.status}>
          {(aria) => (
            <NativeSelect {...aria} name="status" defaultValue={v.status}>
              {SCOPE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {SCOPE_STATUS_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id={`${idPrefix}-warranty`} label="Warranty (months)" hint="Shown to the investor." error={e.warrantyMonths}>
          {(aria) => <Input {...aria} name="warrantyMonths" inputMode="numeric" defaultValue={v.warrantyMonths} />}
        </Field>
        <Field id={`${idPrefix}-cost`} label="Planned cost" hint="Internal. Never shown to investors, agents or crew." error={e.plannedCost}>
          {(aria) => <Input {...aria} name="plannedCost" inputMode="decimal" defaultValue={v.plannedCost} />}
        </Field>
        <Field id={`${idPrefix}-order`} label="Order" hint="Lower numbers list first." error={e.sortOrder}>
          {(aria) => <Input {...aria} name="sortOrder" inputMode="numeric" defaultValue={v.sortOrder} />}
        </Field>
      </div>
      <SubmitButton className="sm:self-start" pendingLabel="Saving…">
        {scopeItemId ? "Save work item" : "Add work item"}
      </SubmitButton>
    </form>
  );
}

export type SystemFormValues = {
  system: PropertySystem;
  installYear: string;
  makeModel: string;
  warrantyExpiresAt: string;
  warrantyDocId: string;
  notes: string;
};

export function SystemForm({
  dealId,
  propertyId,
  systemId = null,
  values,
  documents,
  idPrefix,
}: {
  dealId: string;
  propertyId: string;
  systemId?: string | null;
  values?: SystemFormValues;
  documents: { id: string; label: string }[];
  idPrefix: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveSystem.bind(null, dealId, propertyId, systemId), {});
  const e = state.errors ?? {};
  const v = values ?? { system: "roof", installYear: "", makeModel: "", warrantyExpiresAt: "", warrantyDocId: "", notes: "" };
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Result state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-system`} label="System" error={e.system}>
          {(aria) => (
            <NativeSelect {...aria} name="system" defaultValue={v.system}>
              {PROPERTY_SYSTEMS.map((s) => (
                <option key={s} value={s}>
                  {SYSTEM_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id={`${idPrefix}-year`} label="Install year" error={e.installYear}>
          {(aria) => <Input {...aria} name="installYear" inputMode="numeric" defaultValue={v.installYear} />}
        </Field>
        <Field id={`${idPrefix}-make`} label="Make and model" error={e.makeModel}>
          {(aria) => <Input {...aria} name="makeModel" defaultValue={v.makeModel} maxLength={200} />}
        </Field>
        <Field id={`${idPrefix}-expires`} label="Warranty until" error={e.warrantyExpiresAt}>
          {(aria) => <Input {...aria} name="warrantyExpiresAt" type="date" defaultValue={v.warrantyExpiresAt} />}
        </Field>
        <Field
          id={`${idPrefix}-doc`}
          label="Warranty document"
          hint="From this deal's documents. Investors see the link only if they can open the document."
          className="sm:col-span-2"
          error={e.warrantyDocId}
        >
          {(aria) => (
            <NativeSelect {...aria} name="warrantyDocId" defaultValue={v.warrantyDocId}>
              <option value="">None</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id={`${idPrefix}-notes`} label="Notes" className="sm:col-span-2" error={e.notes}>
          {(aria) => <Textarea {...aria} name="notes" defaultValue={v.notes} maxLength={1000} rows={2} />}
        </Field>
      </div>
      <SubmitButton className="sm:self-start" pendingLabel="Saving…">
        {systemId ? "Save system" : "Add system"}
      </SubmitButton>
    </form>
  );
}

export function RelabelPhotoForm({
  dealId,
  photoId,
  values,
}: {
  dealId: string;
  photoId: string;
  values: { phase: PhotoPhase; room: string; altText: string };
}) {
  const [state, action] = useActionState<FormState, FormData>(relabelPhotoAction.bind(null, dealId, photoId), {});
  const e = state.errors ?? {};
  const prefix = `photo-${photoId}`;
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Result state={state} />
      <Field id={`${prefix}-phase`} label="Stage" error={e.phase}>
        {(aria) => (
          <NativeSelect {...aria} name="phase" defaultValue={values.phase}>
            {PHOTO_PHASES.map((p) => (
              <option key={p} value={p}>
                {PHASE_LABEL[p]}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field id={`${prefix}-room`} label="Room" error={e.room}>
        {(aria) => <Input {...aria} name="room" defaultValue={values.room} maxLength={80} />}
      </Field>
      <Field id={`${prefix}-alt`} label="Description (alt text)" hint="What the photo shows, for people who can't see it. Leave blank to use stage and room." error={e.altText}>
        {(aria) => <Textarea {...aria} name="altText" defaultValue={values.altText} maxLength={300} rows={2} />}
      </Field>
      <SubmitButton size="sm" className="self-start" pendingLabel="Saving…">
        Save label
      </SubmitButton>
    </form>
  );
}

export function PairPhotosForm({
  dealId,
  befores,
  afters,
}: {
  dealId: string;
  befores: { id: string; label: string }[];
  afters: { id: string; label: string }[];
}) {
  const [state, action] = useActionState<FormState, FormData>(pairPhotosAction.bind(null, dealId), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Result state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pair-before" label="Before photo" error={e.before}>
          {(aria) => (
            <NativeSelect {...aria} name="before" defaultValue="">
              <option value="">Choose…</option>
              {befores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id="pair-after" label="After photo" error={e.after}>
          {(aria) => (
            <NativeSelect {...aria} name="after" defaultValue="">
              <option value="">Choose…</option>
              {afters.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      </div>
      <SubmitButton className="sm:self-start" pendingLabel="Pairing…">
        Pair before and after
      </SubmitButton>
    </form>
  );
}

/** A destructive action that asks once before it runs. */
export function ConfirmAction({ action, label, confirmText }: { action: () => Promise<FormState>; label: string; confirmText: string }) {
  const [asking, setAsking] = useState(false);
  const [state, run] = useActionState<FormState, FormData>(() => action(), {});
  if (!asking) {
    return (
      <div className="flex flex-col gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>
          {label}
        </Button>
        <Result state={state} />
      </div>
    );
  }
  return (
    <form action={run} className="flex flex-col gap-2 rounded-md border border-destructive/50 p-2" role="group" aria-label={confirmText}>
      <p className="text-sm">{confirmText}</p>
      <div className="flex gap-2">
        <SubmitButton size="sm" variant="destructive" pendingLabel="Working…" autoFocus>
          Yes, {label.toLowerCase()}
        </SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
      <Result state={state} />
    </form>
  );
}
