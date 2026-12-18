import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { canUseChat } from "@/lib/server/chat-access";

export const metadata: Metadata = { title: "Assistant · Investor Portal" };

async function Content() {
  const user = await requireRole("investor");
  // The proxy already returns 404 for viewers; this is the server-side check.
  if (!(await canUseChat(user))) notFound();
  return (
    <Card>
      <CardTitle>Document assistant</CardTitle>
      <CardDescription>
        Soon you&apos;ll be able to ask questions about your approved documents here, with every answer linked to its
        source page.
      </CardDescription>
    </Card>
  );
}

export default function ChatPage() {
  return (
    <>
      <PageHeader title="Assistant" />
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </>
  );
}
