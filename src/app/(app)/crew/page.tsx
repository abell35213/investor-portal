import { Camera } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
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
  // crew_properties lists only live assignments and only property details; RLS hides the rest.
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
          When you are assigned to a renovation, the property appears here until your access ends. Photos you already took
          keep uploading by themselves.
        </CardDescription>
      </Card>
    );
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {properties.map((p) => (
        <li key={p.assignment_id}>
          <Card className="relative focus-within:ring-[3px] focus-within:ring-ring/50">
            <CardHeader>
              <CardTitle className="text-base">
                <Link href={`/crew/properties/${p.property_id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
                  {p.address_line1}
                </Link>
              </CardTitle>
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
            <p className="mt-3 inline-flex items-center gap-2 text-sm font-medium" aria-hidden="true">
              <Camera className="size-4" /> Photos and work items
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export default function CrewPage() {
  return (
    <>
      <PageHeader title="My properties" description="Renovations you are assigned to. Choose one to take photos or mark work done." />
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </>
  );
}
