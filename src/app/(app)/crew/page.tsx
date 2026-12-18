import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { formatDate } from "@/lib/deals/metrics";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Crew · Investor Portal" };

async function Content() {
  await requireRole("crew");
  const supabase = await createClient();
  // crew_properties holds no money fields and only live assignments; RLS hides the rest.
  const { data: properties, error } = await supabase
    .from("crew_properties")
    .select("assignment_id, property_id, address_line1, address_line2, city, state, postal_code, beds, baths, sqft, access_expires_at")
    .order("address_line1");
  if (error) throw new Error(`loading assigned properties failed: ${error.message}`);

  if (!properties?.length) {
    return (
      <Card>
        <CardTitle className="text-base">No properties assigned right now</CardTitle>
        <CardDescription>
          When you are assigned to a renovation, the property appears here until your access ends. Photo upload arrives
          here with the renovation tools.
        </CardDescription>
      </Card>
    );
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {properties.map((p) => (
        <li key={p.assignment_id}>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{p.address_line1}</CardTitle>
              <CardDescription>
                {[p.address_line2, `${p.city}, ${p.state} ${p.postal_code}`].filter(Boolean).join(", ")}
              </CardDescription>
            </CardHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {p.beds != null && (
                <>
                  <dt className="text-muted-foreground">Home</dt>
                  <dd>
                    {p.beds} bed · {p.baths ?? "?"} bath{p.sqft ? ` · ${p.sqft.toLocaleString("en-US")} sq ft` : ""}
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">Access until</dt>
              <dd>{p.access_expires_at ? formatDate(p.access_expires_at) : ""}</dd>
            </dl>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export default function CrewPage() {
  return (
    <>
      <PageHeader title="My properties" description="Renovations you are assigned to." />
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </>
  );
}
