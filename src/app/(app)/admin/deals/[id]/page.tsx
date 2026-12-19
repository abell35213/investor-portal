import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/components/action-form";
import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { dayCount, daysInStage, defaultCrewExpiryDate, formatDate } from "@/lib/deals/metrics";
import { centsToDollarInput, formatCents } from "@/lib/deals/money";
import { PARTY_LABEL, STAGE_LABEL } from "@/lib/deals/stages";
import { getDealInternal, suggestedMarginCents } from "@/lib/server/deal-internal";
import { formatAddress, getDealRoom } from "@/lib/server/deals";
import { createClient } from "@/lib/supabase/server";

import { endAssignment, moveMilestone, removeMilestone } from "../actions";
import { AdminDealDocuments } from "./documents-section";
import {
  AddMilestoneForm,
  AssignAgentForm,
  AssignCrewForm,
  DealDetailsForm,
  InternalNumbersForm,
  MilestoneForm,
} from "./deal-admin-forms";

/** Upload forms on this page start AI extraction in after(); server actions take the page's limit. */
export const maxDuration = 300;

export const metadata: Metadata = { title: "Deal · Admin" };

async function ManageDeal({ params }: { params: PageProps<"/admin/deals/[id]">["params"] }) {
  await requireRole("admin");
  const { id } = await params;
  const deal = await getDealRoom(id);
  const supabase = await createClient();
  const [{ data: assignments }, { data: staff }, internal] = await Promise.all([
    supabase
      .from("deal_assignments")
      .select("id, role, access_expires_at, expiry_follows_renovation, ended_at, ended_reason, profile:profiles!deal_assignments_profile_id_org_id_fkey(full_name, email)")
      .eq("deal_id", deal.id)
      .order("created_at"),
    supabase.from("profiles").select("id, full_name, role").in("role", ["agent", "crew"]).is("deactivated_at", null).order("full_name"),
    getDealInternal(deal.id),
  ]);
  const suggested = await suggestedMarginCents(deal.contract_price_cents, internal);

  const now = new Date();
  const renovation = deal.milestones.find((m) => m.stage === "renovation");
  const renovationExit = deal.events.find((e) => e.stage === "renovation" && e.exited_at)?.exited_at ?? null;
  const renovationDone = renovationExit && renovation?.status === "done" ? renovationExit : null;
  const defaultEndsOn = defaultCrewExpiryDate({ renovationCompletedAt: renovationDone, renovationDueOn: renovation?.due_on ?? null, now });
  const live = (assignments ?? []).filter((a) => !a.ended_at && (!a.access_expires_at || Date.parse(a.access_expires_at) > now.getTime()));
  const past = (assignments ?? []).filter((a) => !live.includes(a));
  const p = deal.property;

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href="/admin/deals" className="min-h-6 w-fit text-sm underline underline-offset-4">
          Back to pipeline
        </Link>
        <PageHeader title={p ? p.address_line1 : "Deal"} description={`${p ? formatAddress(p) : ""} · ${deal.entity?.legal_name ?? ""}`} />
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">{STAGE_LABEL[deal.stage]}</Badge>
          <span className="text-sm text-muted-foreground">{dayCount(daysInStage(deal.stage_entered_at, now))} in stage</span>
          <Link href={`/deals/${deal.id}`} className="min-h-6 text-sm underline underline-offset-4">
            Open the investor&apos;s deal room
          </Link>
          <Link href={`/admin/deals/${deal.id}/renovation`} className="min-h-6 text-sm underline underline-offset-4">
            Renovation: scope, systems and photos
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card aria-labelledby="deal-details">
          <CardHeader>
            <CardTitle id="deal-details">Deal</CardTitle>
            <CardDescription>The investor sees the stage, dates and contract price.</CardDescription>
          </CardHeader>
          <DealDetailsForm
            dealId={deal.id}
            values={{
              stage: deal.stage,
              reservedOn: deal.reserved_on ?? "",
              contractPrice: centsToDollarInput(deal.contract_price_cents),
              targetCloseDate: deal.target_close_date ?? "",
              closedOn: deal.closed_on ?? "",
              terminatedOn: deal.terminated_on ?? "",
            }}
          />
        </Card>

        <Card aria-labelledby="internal-numbers" className="border-amber-700/40">
          <CardHeader>
            <CardTitle id="internal-numbers">Internal numbers</CardTitle>
            <CardDescription>Admins only. Never shown to investors, agents or crew, and never sent to the investor assistant.</CardDescription>
          </CardHeader>
          <InternalNumbersForm
            dealId={deal.id}
            values={{
              acquisitionPrice: centsToDollarInput(internal?.acquisition_price_cents),
              rehabBudget: centsToDollarInput(internal?.rehab_budget_cents),
              rehabActual: centsToDollarInput(internal?.rehab_actual_cents),
              margin: centsToDollarInput(internal?.margin_cents),
              notes: internal?.notes ?? "",
            }}
            suggestedMargin={suggested === null ? null : formatCents(suggested)}
          />
        </Card>
      </div>

      {deal.entity && (
        <Suspense fallback={<Loading label="Loading documents…" />}>
          <AdminDealDocuments dealId={deal.id} entityId={deal.entity.id} now={now} />
        </Suspense>
      )}

      <Card aria-labelledby="team">
        <CardHeader>
          <CardTitle id="team">Agent and crew</CardTitle>
          <CardDescription>
            The agent sees this deal and can move its stage. Crew see only the property, with no money, until their access ends.
          </CardDescription>
        </CardHeader>
        {live.length > 0 ? (
          <ul className="flex flex-col divide-y">
            {live.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm">
                  <p className="font-medium">
                    {a.profile?.full_name} <Badge>{a.role === "agent" ? "Agent" : "Crew"}</Badge>
                  </p>
                  {a.role === "crew" && a.access_expires_at && (
                    <p className="text-muted-foreground">
                      Access ends {formatDate(a.access_expires_at)}
                      {a.expiry_follows_renovation ? " (moves to Renovation complete + 7 days)" : " (set by hand)"}
                    </p>
                  )}
                </div>
                <ActionButton action={endAssignment.bind(null, deal.id, a.id)} label="End access" pendingLabel="Ending…" variant="destructive" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nobody is assigned yet.</p>
        )}
        <div className="grid gap-6 border-t pt-4 md:grid-cols-2">
          <AssignAgentForm dealId={deal.id} agents={(staff ?? []).filter((s) => s.role === "agent").map((s) => ({ id: s.id, name: s.full_name }))} />
          <AssignCrewForm
            dealId={deal.id}
            crew={(staff ?? []).filter((s) => s.role === "crew").map((s) => ({ id: s.id, name: s.full_name }))}
            defaultEndsOn={defaultEndsOn}
          />
        </div>
        {past.length > 0 && (
          <details className="text-sm">
            <summary className="min-h-6 cursor-pointer">Ended assignments ({past.length})</summary>
            <ul className="mt-2 flex flex-col gap-1 text-muted-foreground">
              {past.map((a) => (
                <li key={a.id}>
                  {a.profile?.full_name} ({a.role}):{" "}
                  {a.ended_at
                    ? `ended ${formatDate(a.ended_at)}${a.ended_reason === "expired" ? " at expiry" : ""}`
                    : `expired ${formatDate(a.access_expires_at)}`}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      <Card aria-labelledby="milestones">
        <CardHeader>
          <CardTitle id="milestones">Timeline</CardTitle>
          <CardDescription>
            Stage steps follow the deal&apos;s stage (move the deal to change them) and can be skipped. Steps you add can be
            ticked, moved and removed.
          </CardDescription>
        </CardHeader>
        <ol className="flex flex-col divide-y">
          {deal.milestones.map((m) => (
            <li key={m.id} className="flex flex-col gap-3 py-4">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {m.label}
                <Badge variant="outline">{m.stage ? STAGE_LABEL[m.stage] : "Added step"}</Badge>
                <span className="font-normal text-muted-foreground">Who: {PARTY_LABEL[m.responsible]}</span>
              </p>
              <MilestoneForm
                dealId={deal.id}
                milestone={{
                  id: m.id,
                  stage: m.stage,
                  label: m.label,
                  status: m.status,
                  responsible: m.responsible,
                  dueOn: m.due_on ?? "",
                  investorDescription: m.investor_description ?? "",
                }}
              />
              {m.stage === null && (
                <div className="flex flex-wrap gap-2">
                  <ActionButton action={moveMilestone.bind(null, deal.id, m.id, "up")} label="Move up" />
                  <ActionButton action={moveMilestone.bind(null, deal.id, m.id, "down")} label="Move down" />
                  <ActionButton action={removeMilestone.bind(null, deal.id, m.id)} label="Remove step" variant="destructive" />
                </div>
              )}
            </li>
          ))}
        </ol>
        <div className="border-t pt-4">
          <h3 className="mb-3 text-sm font-medium">Add a step</h3>
          <AddMilestoneForm dealId={deal.id} steps={deal.milestones.map((m) => ({ label: m.label, sortOrder: m.sort_order }))} />
        </div>
      </Card>
    </>
  );
}

export default function ManageDealPage({ params }: PageProps<"/admin/deals/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <ManageDeal params={params} />
    </Suspense>
  );
}
