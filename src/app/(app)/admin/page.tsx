import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Admin · Investor Portal" };

async function Overview() {
  await requireRole("admin");
  const supabase = await createClient();
  const [users, entities, pending] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }).is("deactivated_at", null),
    supabase.from("investing_entities").select("id", { count: "exact", head: true }),
    supabase.from("invitations").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
  ]);
  const tiles = [
    { href: "/admin/users", label: "Active users", value: users.count ?? 0 },
    { href: "/admin/entities", label: "Investing entities", value: entities.count ?? 0 },
    { href: "/admin/invitations", label: "Requests waiting for approval", value: pending.count ?? 0 },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {tiles.map((t) => (
        <Card key={t.href}>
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
      <PageHeader title="Admin" description="Users, entities, invitations and the audit log." />
      <Suspense fallback={<Loading />}>
        <Overview />
      </Suspense>
    </>
  );
}
