import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { RENOVATION_ALERT_DAYS, renovationAlerts } from "@/lib/deals/metrics";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Admin · Investor Portal" };

async function Overview() {
  await requireRole("admin");
  const supabase = await createClient();
  const [users, entities, pending, deals] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }).is("deactivated_at", null),
    supabase.from("investing_entities").select("id", { count: "exact", head: true }),
    supabase.from("invitations").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
    supabase.from("deals").select("id, stage, stage_entered_at"),
  ]);
  const stuck = renovationAlerts(deals.data ?? []);
  const tiles = [
    { href: "/admin/deals", label: "Deals in the pipeline", value: deals.data?.length ?? 0 },
    { href: "/admin/deals", label: `In Renovation over ${RENOVATION_ALERT_DAYS} days`, value: stuck.length },
    { href: "/admin/users", label: "Active users", value: users.count ?? 0 },
    { href: "/admin/entities", label: "Investing entities", value: entities.count ?? 0 },
    { href: "/admin/invitations", label: "Requests waiting for approval", value: pending.count ?? 0 },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tiles.map((t) => (
        <Card key={t.label}>
          <CardDescription>{t.label}</CardDescription>
          <CardTitle className="text-3xl">{t.value}</CardTitle>
          <Link href={t.href} className="min-h-6 text-sm underline underline-offset-4">
            View <span className="sr-only">{t.label.toLowerCase()}</span>
          </Link>
        </Card>
      ))}
    </div>
  );
}

export default function AdminPage() {
  return (
    <>
      <PageHeader title="Admin" description="Pipeline, users, entities, invitations and the audit log." />
      <Suspense fallback={<Loading />}>
        <Overview />
      </Suspense>
    </>
  );
}
