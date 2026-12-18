import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { requireRole } from "@/lib/auth/current-user";
import { pendingDisclosuresFor } from "@/lib/server/acknowledgments";

import { AcceptDisclosuresForm } from "./accept-form";

export const metadata: Metadata = { title: "Before you start · Investor Portal" };

async function Disclosures() {
  const user = await requireRole("investor");
  const pending = await pendingDisclosuresFor(user.id);
  if (pending.length === 0) redirect("/dashboard");
  return <AcceptDisclosuresForm disclosures={pending} />;
}

export default function DisclosuresPage() {
  return (
    <>
      <PageHeader
        title="Before you start"
        description="Please read these disclosures. We record your acceptance of each one, with its version and the date."
      />
      <Suspense fallback={<Loading />}>
        <Disclosures />
      </Suspense>
    </>
  );
}
