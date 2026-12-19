import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActivityFeed, ContactCard, Timeline } from "@/components/deals/deal-room-sections";
import { DealDocuments } from "@/components/documents/deal-documents";
import { Loading, PageHeader } from "@/components/page-header";
import { RenovationSection } from "@/components/renovation/renovation-section";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { dayCount, daysInStage, formatDate } from "@/lib/deals/metrics";
import { formatCents } from "@/lib/deals/money";
import { STAGE_LABEL } from "@/lib/deals/stages";
import { formatAddress, getDealRoom } from "@/lib/server/deals";
import { canSeeRenovation } from "@/lib/server/renovation";

import { MoveStageForm } from "./move-stage-form";

/** Upload forms on this page start AI extraction in after(); server actions take the page's limit. */
export const maxDuration = 300;

export const metadata: Metadata = { title: "Deal room · Investor Portal" };

/**
 * Deal room for investors (through their entity), the assigned agent and admins. Crew
 * and anyone who can't read the deal get a 404 from the proxy before this renders.
 */
async function DealRoomContent({ params }: { params: PageProps<"/deals/[id]">["params"] }) {
  const user = await requireRole("investor", "agent", "admin");
  const { id } = await params;
  const deal = await getDealRoom(id);
  const audience = user.role === "investor" ? "investor" : "staff";
  const now = new Date();
  const days = daysInStage(deal.stage_entered_at, now);
  const p = deal.property;
  const showRenovation = await canSeeRenovation(user, deal.entity?.id ?? null);

  return (
    <>
      <div className="flex flex-col gap-2">
        {user.role === "admin" && (
          <Link href={`/admin/deals/${deal.id}`} className="min-h-6 w-fit text-sm underline underline-offset-4">
            Manage this deal
          </Link>
        )}
        <PageHeader title={p ? p.address_line1 : "Deal"} description={p ? formatAddress(p) : undefined} />
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">{STAGE_LABEL[deal.stage]}</Badge>
          <span className="text-sm text-muted-foreground">
            {days === 0 ? `Entered ${STAGE_LABEL[deal.stage]} today` : `${dayCount(days)} in ${STAGE_LABEL[deal.stage]}`}
          </span>
        </div>
      </div>

      {(user.role === "agent" || user.role === "admin") && (
        <Card aria-labelledby="move-title">
          <CardHeader>
            <CardTitle id="move-title">Move the deal</CardTitle>
          </CardHeader>
          <MoveStageForm dealId={deal.id} stage={deal.stage} />
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Timeline deal={deal} audience={audience} />
        <div className="flex flex-col gap-6">
          <ContactCard deal={deal} />
          <Card aria-labelledby="details-title">
            <CardHeader>
              <CardTitle id="details-title">Purchase details</CardTitle>
            </CardHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Owner</dt>
              <dd>{deal.entity?.legal_name}</dd>
              {deal.contract_price_cents !== null && (
                <>
                  <dt className="text-muted-foreground">Contract price</dt>
                  <dd>{formatCents(deal.contract_price_cents)}</dd>
                </>
              )}
              {deal.reserved_on && (
                <>
                  <dt className="text-muted-foreground">Reserved</dt>
                  <dd>{formatDate(deal.reserved_on)}</dd>
                </>
              )}
              {deal.target_close_date && !deal.closed_on && (
                <>
                  <dt className="text-muted-foreground">Target closing</dt>
                  <dd>{formatDate(deal.target_close_date)}</dd>
                </>
              )}
              {deal.closed_on && (
                <>
                  <dt className="text-muted-foreground">Closed</dt>
                  <dd>{formatDate(deal.closed_on)}</dd>
                </>
              )}
              {p?.beds != null && (
                <>
                  <dt className="text-muted-foreground">Home</dt>
                  <dd>
                    {p.beds} bed · {p.baths ?? "?"} bath{p.sqft ? ` · ${p.sqft.toLocaleString("en-US")} sq ft` : ""}
                    {p.year_built ? ` · built ${p.year_built}` : ""}
                  </dd>
                </>
              )}
            </dl>
          </Card>
          <ActivityFeed deal={deal} audience={audience} now={now} />
        </div>
      </div>

      {showRenovation && (
        <Suspense fallback={<Loading label="Loading the renovation…" />}>
          <RenovationSection dealId={deal.id} propertyId={deal.property_id} now={now} />
        </Suspense>
      )}

      <Suspense fallback={<Loading label="Loading documents…" />}>
        <DealDocuments dealId={deal.id} entityId={deal.entity?.id ?? null} user={user} now={now} />
      </Suspense>
    </>
  );
}

export default function DealRoomPage({ params }: PageProps<"/deals/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <DealRoomContent params={params} />
    </Suspense>
  );
}
