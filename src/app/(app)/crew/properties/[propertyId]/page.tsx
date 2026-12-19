import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CaptureFlow } from "@/components/crew/capture-flow";
import { Loading, PageHeader } from "@/components/page-header";
import { requireRole } from "@/lib/auth/current-user";
import { listPropertyScope } from "@/lib/server/renovation";
import { createClient } from "@/lib/supabase/server";
import { uuid } from "@/lib/validation";

export const metadata: Metadata = { title: "Take photos · Investor Portal" };

/**
 * One assigned property: phase, then room or work item, then camera. The proxy has already
 * returned a real 404 unless this is one of the crew member's live assignments; this checks again.
 */
async function Content({ params }: { params: PageProps<"/crew/properties/[propertyId]">["params"] }) {
  await requireRole("crew");
  const { propertyId } = await params;
  if (!uuid.safeParse(propertyId).success) notFound();
  const supabase = await createClient();
  const { data: property } = await supabase
    .from("crew_properties")
    .select("property_id, address_line1, address_line2, city, state, postal_code")
    .eq("property_id", propertyId)
    .limit(1)
    .maybeSingle();
  if (!property?.property_id || !property.address_line1) notFound();
  const scope = await listPropertyScope(propertyId);
  const place = [property.address_line2, `${property.city}, ${property.state} ${property.postal_code}`].filter(Boolean).join(", ");

  return (
    <>
      <Link href="/crew" className="min-h-6 w-fit text-sm underline underline-offset-4">
        All my properties
      </Link>
      <PageHeader title={property.address_line1} description={place} />
      <CaptureFlow property={{ id: property.property_id, label: property.address_line1 }} scope={scope} />
    </>
  );
}

export default function CrewPropertyPage({ params }: PageProps<"/crew/properties/[propertyId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
