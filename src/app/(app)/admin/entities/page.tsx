import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { ENTITY_ROLE_LABEL, ENTITY_TYPE_LABEL } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { CreateEntityForm } from "./create-entity-form";

export const metadata: Metadata = { title: "Entities · Admin" };

async function Entities() {
  await requireRole("admin");
  const supabase = await createClient();
  const { data: entities } = await supabase
    .from("investing_entities")
    .select("id, legal_name, type, state, ein_last4, entity_members(id, role, user_id, profiles!entity_members_user_id_org_id_fkey(full_name))")
    .order("legal_name");
  return (
    <div className="flex flex-col gap-4">
      {(entities ?? []).map((e) => (
        <Card key={e.id}>
          <CardHeader>
            <CardTitle>{e.legal_name}</CardTitle>
            <CardDescription>
              {ENTITY_TYPE_LABEL[e.type]} · {e.state}
              {e.ein_last4 ? ` · EIN ending ${e.ein_last4}` : ""}
            </CardDescription>
          </CardHeader>
          <ul className="flex flex-col gap-1 text-sm">
            {e.entity_members.map((m) => (
              <li key={m.id} className="flex items-center gap-2">
                <Link href={`/admin/users/${m.user_id}`} className="min-h-6 underline underline-offset-4">
                  {m.profiles?.full_name ?? "Member"}
                </Link>
                <Badge>{ENTITY_ROLE_LABEL[m.role]}</Badge>
              </li>
            ))}
            {e.entity_members.length === 0 && <li className="text-muted-foreground">No members yet. Invite an owner from Invitations.</li>}
          </ul>
        </Card>
      ))}
    </div>
  );
}

export default function EntitiesPage() {
  return (
    <>
      <PageHeader title="Investing entities" />
      <Card>
        <CardHeader>
          <CardTitle>New entity</CardTitle>
        </CardHeader>
        <CreateEntityForm />
      </Card>
      <Suspense fallback={<Loading />}>
        <Entities />
      </Suspense>
    </>
  );
}
