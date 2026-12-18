import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Agent · Investor Portal" };

async function Content() {
  const user = await requireRole("agent");
  return (
    <Card>
      <CardTitle>Welcome, {user.fullName}</CardTitle>
      <CardDescription>Deals assigned to you will appear here once deals are set up.</CardDescription>
    </Card>
  );
}

export default function AgentPage() {
  return (
    <>
      <PageHeader title="My deals" />
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </>
  );
}
