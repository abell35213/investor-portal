import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { ENTITY_ROLE_LABEL, ENTITY_TYPE_LABEL } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { RequestMemberForm } from "./request-member-form";

export const metadata: Metadata = { title: "Dashboard · Investor Portal" };

async function Entities() {
  const user = await requireRole("investor");
  const supabase = await createClient();
  // RLS limits every query here to the user's own entities.
  const { data: entities } = await supabase
    .from("investing_entities")
    .select("id, legal_name, type, state, ein_last4, entity_members(id, role, user_id, profiles!entity_members_user_id_org_id_fkey(full_name))")
    .order("legal_name");
  const { data: requests } = await supabase
    .from("invitations")
    .select("id, entity_id, email, entity_role, status")
    .eq("status", "pending_approval");

  if (!entities?.length) {
    return (
      <Card>
        <CardTitle>No investing entities yet</CardTitle>
        <CardDescription>
          Your account manager will connect your entity (LLC, trust, IRA or personal) to your account. Your deals will
          appear here after that.
        </CardDescription>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {entities.map((entity) => {
        const mine = entity.entity_members.find((m) => m.user_id === user.id);
        const isOwner = mine?.role === "owner";
        const pending = (requests ?? []).filter((r) => r.entity_id === entity.id);
        return (
          <Card key={entity.id}>
            <CardHeader>
              <CardTitle>{entity.legal_name}</CardTitle>
              <CardDescription>
                {ENTITY_TYPE_LABEL[entity.type]} · {entity.state}
                {entity.ein_last4 ? ` · EIN ending ${entity.ein_last4}` : ""}
                {mine ? ` · You are ${ENTITY_ROLE_LABEL[mine.role].toLowerCase()}` : ""}
              </CardDescription>
            </CardHeader>
            <div>
              <h3 className="mb-2 text-sm font-medium">People with access</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {entity.entity_members.map((m) => (
                  <li key={m.id} className="flex items-center gap-2">
                    <span>{m.profiles?.full_name ?? "Member"}</span>
                    <Badge>{ENTITY_ROLE_LABEL[m.role]}</Badge>
                  </li>
                ))}
              </ul>
            </div>
            {isOwner && (
              <div className="flex flex-col gap-3 border-t pt-4">
                <h3 className="text-sm font-medium">Add a co-owner or viewer</h3>
                {pending.length > 0 && (
                  <ul className="text-sm text-muted-foreground">
                    {pending.map((r) => (
                      <li key={r.id}>
                        {r.email} ({r.entity_role ? ENTITY_ROLE_LABEL[r.entity_role] : ""}): waiting for admin approval
                      </li>
                    ))}
                  </ul>
                )}
                <RequestMemberForm entityId={entity.id} entityName={entity.legal_name} />
              </div>
            )}
          </Card>
        );
      })}
      <p className="text-sm text-muted-foreground">Deals, documents and photos for each entity arrive here as they&apos;re added.</p>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="Your investments" description="Investing entities you can access." />
      <Suspense fallback={<Loading />}>
        <Entities />
      </Suspense>
    </>
  );
}
