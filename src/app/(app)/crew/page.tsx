import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Crew · Investor Portal" };

async function Content() {
  const user = await requireRole("crew");
  return (
    <Card>
      <CardTitle>Welcome, {user.fullName}</CardTitle>
      <CardDescription>Properties assigned to you will appear here, with photo upload, once renovation work is set up.</CardDescription>
    </Card>
  );
}

export default function CrewPage() {
  return (
    <>
      <PageHeader title="My properties" />
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </>
  );
}
