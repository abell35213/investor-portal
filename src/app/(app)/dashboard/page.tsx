import type { Metadata } from "next";
import { Suspense } from "react";

import { DealCard } from "@/components/deals/deal-card";
import { DocumentList } from "@/components/documents/document-list";
import { RequestList } from "@/components/documents/request-list";
import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { ENTITY_ROLE_LABEL, ENTITY_TYPE_LABEL } from "@/lib/auth/roles";
import { needsUpload } from "@/lib/documents/types";
import { checklistProgress, onboardingChecklist } from "@/lib/onboarding/checklist";
import { listVisibleDeals } from "@/lib/server/deals";
import { coverPhotosFor } from "@/lib/server/renovation";
import { listRequestsForEntities } from "@/lib/server/document-requests";
import { listEntityDocuments } from "@/lib/server/documents";
import { createClient } from "@/lib/supabase/server";

import { OnboardingChecklist } from "./onboarding-checklist";
import { RequestMemberForm } from "./request-member-form";

/** Upload forms on this page start AI extraction in after(); server actions take the page's limit. */
export const maxDuration = 300;

export const metadata: Metadata = { title: "Dashboard · Investor Portal" };

async function Investments() {
  const user = await requireRole("investor");
  const supabase = await createClient();
  // RLS limits every query here to the user's own entities.
  const { data: entities } = await supabase
    .from("investing_entities")
    .select("id, legal_name, type, state, ein_last4, entity_members(id, role, user_id, profiles!entity_members_user_id_org_id_fkey(full_name))")
    .order("legal_name");
  const { data: memberRequests } = await supabase
    .from("invitations")
    .select("id, entity_id, email, entity_role, status")
    .eq("status", "pending_approval");
  // RLS: only deals of the user's own entities come back.
  const deals = await listVisibleDeals();
  // Cover photos, where the user may see them (RLS: viewers and other entities get none).
  const covers = await coverPhotosFor(deals.map((d) => d.property_id));
  const now = new Date();
  // RLS: requests of the user's entities; documents only when investor-audience, visible and clean.
  const entityIds = (entities ?? []).map((e) => e.id);
  const [requests, documents] = await Promise.all([listRequestsForEntities(entityIds), listEntityDocuments(entityIds)]);
  const itemsNeeded = requests.filter((r) => needsUpload(r.status)).length;

  if (!entities?.length) {
    return (
      <Card>
        <CardTitle>No investing entities yet</CardTitle>
        <CardDescription>
          Your account manager will connect your entity (LLC, trust, IRA or personal) to your account. Your deals will
          appear here after that.
        </CardDescription>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <p role="status" className="text-sm font-medium">
        {itemsNeeded === 0 ? "No items needed right now." : `Items needed: ${itemsNeeded}`}
      </p>
      {entities.map((entity) => {
        const mine = entity.entity_members.find((m) => m.user_id === user.id);
        const isOwner = mine?.role === "owner";
        const canUpload = mine?.role === "owner" || mine?.role === "co_owner";
        const pending = (memberRequests ?? []).filter((r) => r.entity_id === entity.id);
        const entityRequests = requests.filter((r) => r.entity_id === entity.id);
        const openRequests = entityRequests.filter((r) => needsUpload(r.status) || r.status === "submitted");
        const entityDocuments = documents.filter((d) => d.entity_id === entity.id && d.deal_id === null);
        const checklist = onboardingChecklist({
          twoFactor: true,
          disclosuresAccepted: true, // the proxy holds investors at /disclosures until they accept
          entity,
          requests: entityRequests,
          documents: documents.filter((d) => d.entity_id === entity.id),
        });
        const entityDeals = deals.filter((d) => d.entity?.id === entity.id);
        const headingId = `entity-${entity.id}`;
        return (
          <section key={entity.id} aria-labelledby={headingId} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 id={headingId} className="text-xl font-semibold">
                {entity.legal_name}
              </h2>
              <p className="text-sm text-muted-foreground">
                {ENTITY_TYPE_LABEL[entity.type]} · {entity.state}
                {entity.ein_last4 ? ` · EIN ending ${entity.ein_last4}` : ""}
                {mine ? ` · You are ${ENTITY_ROLE_LABEL[mine.role].toLowerCase()}` : ""}
              </p>
            </div>
            <OnboardingChecklist items={checklist} progress={checklistProgress(checklist)} headingId={`${headingId}-checklist`} />
            <Card aria-labelledby={`${headingId}-items`}>
              <div className="flex flex-col gap-1">
                <h3 id={`${headingId}-items`} className="font-semibold">
                  Items needed
                </h3>
                <p className="text-sm text-muted-foreground">
                  {canUpload ? "Upload each item here. Never send documents by email." : "Owners and co-owners upload these items; you can follow along."}
                </p>
              </div>
              <RequestList requests={openRequests} canUpload={canUpload} emptyText="Nothing is needed from you right now." now={now} />
            </Card>
            {entityDeals.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {entityDeals.map((deal) => (
                  <DealCard key={deal.id} deal={deal} href={`/deals/${deal.id}`} audience="investor" now={now} cover={covers.get(deal.property_id) ?? null} />
                ))}
              </div>
            ) : (
              <Card>
                <CardTitle className="text-base">No properties yet</CardTitle>
                <CardDescription>
                  Your first property appears here once your reservation fee and earnest money are received. Your agent
                  sets it up, and from then on you can follow every step here: contract, renovation, tenant, appraisal
                  and closing.
                </CardDescription>
              </Card>
            )}
            <Card aria-labelledby={`${headingId}-documents`}>
              <h3 id={`${headingId}-documents`} className="font-semibold">
                Entity documents
              </h3>
              <DocumentList
                documents={entityDocuments}
                audience="investor"
                emptyText="Your W-9, entity documents and proof of funds appear here once they are uploaded and checked."
              />
            </Card>
            <Card>
              <div>
                <h3 className="mb-2 text-sm font-medium">People with access</h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {entity.entity_members.map((m) => (
                    <li key={m.id} className="flex items-center gap-2">
                      <span>{m.profiles?.full_name ?? "Member"}</span>
                      <Badge>{ENTITY_ROLE_LABEL[m.role]}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
              {isOwner && (
                <div className="flex flex-col gap-3 border-t pt-4">
                  <h3 className="text-sm font-medium">Add a co-owner or viewer</h3>
                  {pending.length > 0 && (
                    <ul className="text-sm text-muted-foreground">
                      {pending.map((r) => (
                        <li key={r.id}>
                          {r.email} ({r.entity_role ? ENTITY_ROLE_LABEL[r.entity_role] : ""}): waiting for admin approval
                        </li>
                      ))}
                    </ul>
                  )}
                  <RequestMemberForm entityId={entity.id} entityName={entity.legal_name} />
                </div>
              )}
            </Card>
          </section>
        );
      })}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="Your investments" description="Your properties and where each purchase stands." />
      <Suspense fallback={<Loading />}>
        <Investments />
      </Suspense>
    </>
  );
}
