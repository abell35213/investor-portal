"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import {
  DEAL_STAGES,
  MILESTONE_PARTIES,
  MILESTONE_STATUS_LABEL,
  PARTY_LABEL,
  STAGE_LABEL,
  type DealStage,
  type MilestoneParty,
  type MilestoneStatus,
} from "@/lib/deals/stages";
import type { FormState } from "@/lib/validation";

import { addMilestone, assignAgent, assignCrew, saveDealInternal, updateDeal, updateMilestone } from "../actions";

function Result({ state }: { state: FormState }) {
  return state.message ? <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert> : null;
}

export function DealDetailsForm({
  dealId,
  values,
}: {
  dealId: string;
  values: { stage: DealStage; reservedOn: string; contractPrice: string; targetCloseDate: string; closedOn: string; terminatedOn: string };
}) {
  const [state, action] = useActionState<FormState, FormData>(updateDeal.bind(null, dealId), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Result state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="deal-stage" label="Stage" error={e.stage}>
          {(aria) => (
            <NativeSelect {...aria} name="stage" defaultValue={values.stage}>
              {DEAL_STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id="contractPrice" label="Contract price" hint="Shown to the investor." error={e.contractPrice}>
          {(aria) => <Input {...aria} name="contractPrice" inputMode="decimal" defaultValue={values.contractPrice} />}
        </Field>
        <Field id="reservedOn" label="Reserved on" error={e.reservedOn}>
          {(aria) => <Input {...aria} name="reservedOn" type="date" defaultValue={values.reservedOn} />}
        </Field>
        <Field id="targetCloseDate" label="Target closing date" error={e.targetCloseDate}>
          {(aria) => <Input {...aria} name="targetCloseDate" type="date" defaultValue={values.targetCloseDate} />}
        </Field>
        <Field id="closedOn" label="Closed on" hint="Filled in when the deal reaches Closed." error={e.closedOn}>
          {(aria) => <Input {...aria} name="closedOn" type="date" defaultValue={values.closedOn} />}
        </Field>
        <Field
          id="terminatedOn"
          label="Terminated on"
          hint="Only if the deal fell through. Its records are kept for the retention period from this date."
          error={e.terminatedOn}
        >
          {(aria) => <Input {...aria} name="terminatedOn" type="date" defaultValue={values.terminatedOn} />}
        </Field>
      </div>
      <SubmitButton className="sm:self-start" pendingLabel="Saving…">
        Save deal
      </SubmitButton>
    </form>
  );
}

export function InternalNumbersForm({
  dealId,
  values,
  suggestedMargin,
}: {
  dealId: string;
  values: { acquisitionPrice: string; rehabBudget: string; rehabActual: string; margin: string; notes: string };
  suggestedMargin: string | null;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveDealInternal.bind(null, dealId), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Result state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="acquisitionPrice" label="Acquisition price" error={e.acquisitionPrice}>
          {(aria) => <Input {...aria} name="acquisitionPrice" inputMode="decimal" defaultValue={values.acquisitionPrice} />}
        </Field>
        <Field id="rehabBudget" label="Rehab budget" error={e.rehabBudget}>
          {(aria) => <Input {...aria} name="rehabBudget" inputMode="decimal" defaultValue={values.rehabBudget} />}
        </Field>
        <Field id="rehabActual" label="Rehab actual" error={e.rehabActual}>
          {(aria) => <Input {...aria} name="rehabActual" inputMode="decimal" defaultValue={values.rehabActual} />}
        </Field>
        <Field
          id="margin"
          label="Margin"
          hint={suggestedMargin ? `Contract price minus acquisition and rehab: ${suggestedMargin}` : "May be negative."}
          error={e.margin}
        >
          {(aria) => <Input {...aria} name="margin" inputMode="decimal" defaultValue={values.margin} />}
        </Field>
      </div>
      <Field id="notes" label="Internal notes" error={e.notes}>
        {(aria) => <Textarea {...aria} name="notes" rows={3} maxLength={4000} defaultValue={values.notes} />}
      </Field>
      <SubmitButton className="sm:self-start" pendingLabel="Saving…">
        Save internal numbers
      </SubmitButton>
    </form>
  );
}

export function AssignAgentForm({ dealId, agents }: { dealId: string; agents: { id: string; name: string }[] }) {
  const [state, action] = useActionState<FormState, FormData>(assignAgent.bind(null, dealId), {});
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Result state={state} />
      <Field id="agentId" label="Agent" error={state.errors?.profileId}>
        {(aria) => (
          <NativeSelect {...aria} name="profileId" defaultValue="">
            <option value="">Choose an agent</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <SubmitButton size="sm" className="self-start" pendingLabel="Assigning…">
        Assign agent
      </SubmitButton>
    </form>
  );
}

export function AssignCrewForm({
  dealId,
  crew,
  defaultEndsOn,
}: {
  dealId: string;
  crew: { id: string; name: string }[];
  defaultEndsOn: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(assignCrew.bind(null, dealId), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Result state={state} />
      <Field id="crewId" label="Crew member" error={e.profileId}>
        {(aria) => (
          <NativeSelect {...aria} name="profileId" defaultValue="">
            <option value="">Choose a crew member</option>
            {crew.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field
        id="accessEndsOn"
        label="Access ends"
        hint="Default: Renovation complete + 7 days. Keep it and the date moves with Renovation; change it to fix the date."
        error={e.accessEndsOn}
      >
        {(aria) => <Input {...aria} name="accessEndsOn" type="date" defaultValue={defaultEndsOn} />}
      </Field>
      <input type="hidden" name="defaultEndsOn" value={defaultEndsOn} />
      <SubmitButton size="sm" className="self-start" pendingLabel="Assigning…">
        Assign crew
      </SubmitButton>
    </form>
  );
}

export type EditableMilestone = {
  id: string;
  stage: DealStage | null;
  label: string;
  status: MilestoneStatus;
  responsible: MilestoneParty;
  dueOn: string;
  investorDescription: string;
};

export function MilestoneForm({ dealId, milestone }: { dealId: string; milestone: EditableMilestone }) {
  const [state, action] = useActionState<FormState, FormData>(updateMilestone.bind(null, dealId, milestone.id), {});
  const e = state.errors ?? {};
  const p = `m-${milestone.id}`;
  // Stage steps follow the deal's stage; an admin can only skip or restore them.
  const statuses: MilestoneStatus[] =
    milestone.stage === null
      ? ["pending", "current", "done", "skipped"]
      : milestone.status === "skipped"
        ? ["skipped", "pending"]
        : [milestone.status, "skipped"];
  return (
    <form action={action} className="flex flex-col gap-3" noValidate aria-label={`Edit step: ${milestone.label}`}>
      <Result state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${p}-label`} label="Label" error={e.label}>
          {(aria) => <Input {...aria} name="label" defaultValue={milestone.label} />}
        </Field>
        <Field id={`${p}-due`} label="Target date" error={e.dueOn}>
          {(aria) => <Input {...aria} name="dueOn" type="date" defaultValue={milestone.dueOn} />}
        </Field>
        <Field id={`${p}-who`} label="Who" error={e.responsible}>
          {(aria) => (
            <NativeSelect {...aria} name="responsible" defaultValue={milestone.responsible}>
              {MILESTONE_PARTIES.map((party) => (
                <option key={party} value={party}>
                  {PARTY_LABEL[party]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id={`${p}-status`} label="Status" error={e.status}>
          {(aria) => (
            <NativeSelect {...aria} name="status" defaultValue={milestone.status}>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {MILESTONE_STATUS_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      </div>
      <Field id={`${p}-desc`} label="What it means for the investor" error={e.investorDescription}>
        {(aria) => <Textarea {...aria} name="investorDescription" rows={2} maxLength={1000} defaultValue={milestone.investorDescription} />}
      </Field>
      <SubmitButton size="sm" variant="outline" className="self-start" pendingLabel="Saving…">
        Save step
      </SubmitButton>
    </form>
  );
}

export function AddMilestoneForm({ dealId, steps }: { dealId: string; steps: { label: string; sortOrder: number }[] }) {
  const [state, action] = useActionState<FormState, FormData>(addMilestone.bind(null, dealId), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Result state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="new-step-label" label="Step" error={e.label}>
          {(aria) => <Input {...aria} name="label" placeholder="HOA approval" />}
        </Field>
        <Field id="new-step-after" label="After" error={e.afterSortOrder}>
          {(aria) => (
            <NativeSelect {...aria} name="afterSortOrder" defaultValue={String(steps.at(-1)?.sortOrder ?? 0)}>
              {steps.map((s) => (
                <option key={s.sortOrder + s.label} value={s.sortOrder}>
                  {s.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id="new-step-who" label="Who" error={e.responsible}>
          {(aria) => (
            <NativeSelect {...aria} name="responsible" defaultValue="company">
              {MILESTONE_PARTIES.map((party) => (
                <option key={party} value={party}>
                  {PARTY_LABEL[party]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id="new-step-due" label="Target date" error={e.dueOn}>
          {(aria) => <Input {...aria} name="dueOn" type="date" />}
        </Field>
      </div>
      <SubmitButton size="sm" className="self-start" pendingLabel="Adding…">
        Add step
      </SubmitButton>
    </form>
  );
}
