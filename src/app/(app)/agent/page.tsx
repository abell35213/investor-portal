import type { Metadata } from "next";
import { Suspense } from "react";

import { DealCard } from "@/components/deals/deal-card";
import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { listVisibleDeals } from "@/lib/server/deals";
import { coverPhotosFor } from "@/lib/server/renovation";

export const metadata: Metadata = { title: "Agent · Investor Portal" };

async function Content() {
  await requireRole("agent");
  // RLS: an agent gets only the deals they are actively assigned to.
  const deals = await listVisibleDeals();
  // Cover photos, where the user may see them (RLS: viewers and other entities get none).
  const covers = await coverPhotosFor(deals.map((d) => d.property_id));
  const now = new Date();
  if (deals.length === 0) {
    return (
      <Card>
        <CardTitle className="text-base">No deals assigned yet</CardTitle>
        <CardDescription>
          When an admin assigns you to a deal, it appears here. You can then follow its timeline and move it from stage
          to stage.
        </CardDescription>
      </Card>
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {deals.map((deal) => (
        <DealCard key={deal.id} deal={deal} href={`/deals/${deal.id}`} audience="staff" now={now} cover={covers.get(deal.property_id) ?? null} />
      ))}
    </div>
  );
}

export default function AgentPage() {
  return (
    <>
      <PageHeader title="My deals" description="Deals you are assigned to." />
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </>
  );
}
