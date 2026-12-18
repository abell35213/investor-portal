import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/components/action-form";
import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { ENTITY_ROLE_LABEL, ROLE_LABEL } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { uuid } from "@/lib/validation";

import { removeMember } from "../../actions";
import { DeactivateForm, ResetMfaForm } from "./user-admin-forms";

export const metadata: Metadata = { title: "User · Admin" };

const when = (v: string | null) => (v ? new Date(v).toLocaleString("en-US", { timeZone: "America/Chicago" }) : "Never");

async function UserDetail({ params }: { params: PageProps<"/admin/users/[id]">["params"] }) {
  const admin = await requireRole("admin");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data: user } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone, role, deactivated_at, last_mfa_at, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!user) notFound();

  const [{ data: memberships }, { count: codesLeft }, { data: sessions }, { data: recoveries }] = await Promise.all([
    supabase.from("entity_members").select("id, role, investing_entities(legal_name)").eq("user_id", id),
    supabase.from("mfa_recovery_codes").select("id", { count: "exact", head: true }).eq("user_id", id).is("used_at", null),
    supabase.from("user_sessions").select("id, signed_in_at, last_seen_at, revoked_at, user_agent").eq("user_id", id).order("signed_in_at", { ascending: false }).limit(5),
    supabase.from("recovery_events").select("id, method, created_at, note").eq("user_id", id).order("created_at", { ascending: false }).limit(5),
  ]);

  return (
    <>
      <PageHeader title={user.full_name} description={`${user.email} · ${ROLE_LABEL[user.role]}`} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Status</CardTitle>
          </CardHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Account</dt>
            <dd>{user.deactivated_at ? <Badge variant="destructive">Deactivated {when(user.deactivated_at)}</Badge> : <Badge>Active</Badge>}</dd>
            <dt className="text-muted-foreground">Phone on file</dt>
            <dd>{user.phone ?? "None"}</dd>
            <dt className="text-muted-foreground">Last two-factor sign-in</dt>
            <dd>{when(user.last_mfa_at)}</dd>
            <dt className="text-muted-foreground">Recovery codes left</dt>
            <dd>{codesLeft ?? 0} of 10</dd>
          </dl>
          {(sessions ?? []).length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-medium">Recent sessions</h3>
              <ul className="text-sm text-muted-foreground">
                {sessions!.map((s) => (
                  <li key={s.id}>
                    {when(s.signed_in_at)} · last seen {when(s.last_seen_at)}
                    {s.revoked_at ? " · ended" : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        {user.role === "investor" && (
          <Card>
            <CardHeader>
              <CardTitle>Entity access</CardTitle>
              <CardDescription>Removing access also signs the person out everywhere.</CardDescription>
            </CardHeader>
            {(memberships ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No entities.</p>
            ) : (
              <ul className="flex flex-col gap-3 text-sm">
                {memberships!.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {m.investing_entities?.legal_name} <Badge>{ENTITY_ROLE_LABEL[m.role]}</Badge>
                    </span>
                    <ActionButton action={removeMember.bind(null, m.id)} label="Remove access" variant="destructive" />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Reset two-factor</CardTitle>
            <CardDescription>For someone who lost their authenticator and recovery codes.</CardDescription>
          </CardHeader>
          <ResetMfaForm userId={user.id} phone={user.phone} />
          {(recoveries ?? []).length > 0 && (
            <ul className="text-sm text-muted-foreground">
              {recoveries!.map((r) => (
                <li key={r.id}>
                  {when(r.created_at)}: {r.method === "admin_phone" ? "admin reset after phone check" : "recovery code used"}
                </li>
              ))}
            </ul>
          )}
        </Card>
        {!user.deactivated_at && user.id !== admin.id && (
          <Card>
            <CardHeader>
              <CardTitle>Deactivate</CardTitle>
              <CardDescription>Bans the account in Supabase Auth and ends every session immediately.</CardDescription>
            </CardHeader>
            <DeactivateForm userId={user.id} name={user.full_name} />
          </Card>
        )}
      </div>
    </>
  );
}

export default function UserPage({ params }: PageProps<"/admin/users/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <UserDetail params={params} />
    </Suspense>
  );
}
