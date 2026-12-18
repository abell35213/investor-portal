import type { Metadata } from "next";
import { Suspense } from "react";

import { ActionButton } from "@/components/action-form";
import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/current-user";
import { ENTITY_ROLE_LABEL, ROLE_LABEL } from "@/lib/auth/roles";
import { isExpired } from "@/lib/auth/tokens";
import { createClient } from "@/lib/supabase/server";

import { approveRequest, revokeInvitation } from "../actions";
import { InviteInvestorForm, InviteStaffForm } from "./invite-forms";

export const metadata: Metadata = { title: "Invitations · Admin" };

const when = (v: string | null) => (v ? new Date(v).toLocaleString("en-US", { timeZone: "America/Chicago" }) : "");

async function Invitations() {
  await requireRole("admin");
  const supabase = await createClient();
  const [{ data: entities }, { data: invitations }] = await Promise.all([
    supabase.from("investing_entities").select("id, legal_name").order("legal_name"),
    supabase
      .from("invitations")
      .select("id, email, org_role, entity_role, status, expires_at, created_at, investing_entities(legal_name), requester:profiles!invitations_requested_by_fkey(full_name)")
      .in("status", ["pending_approval", "sent"])
      .order("created_at", { ascending: false }),
  ]);
  const pending = (invitations ?? []).filter((i) => i.status === "pending_approval");
  const sent = (invitations ?? []).filter((i) => i.status === "sent");
  const access = (i: (typeof sent)[number]) =>
    i.org_role === "investor" && i.entity_role
      ? `${ENTITY_ROLE_LABEL[i.entity_role]}, ${i.investing_entities?.legal_name ?? ""}`
      : ROLE_LABEL[i.org_role];

  return (
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Invite staff</CardTitle>
          </CardHeader>
          <InviteStaffForm />
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Invite an investor</CardTitle>
          </CardHeader>
          <InviteInvestorForm entities={entities ?? []} />
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Requests from owners</CardTitle>
          <CardDescription>Owners asking to add a co-owner or viewer. Approving sends the invitation.</CardDescription>
        </CardHeader>
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No requests waiting.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Asked by</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pending.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>{i.email}</TableCell>
                  <TableCell>{access(i)}</TableCell>
                  <TableCell>{i.requester?.full_name}</TableCell>
                  <TableCell className="flex flex-wrap gap-2">
                    <ActionButton action={approveRequest.bind(null, i.id)} label="Approve" variant="default" />
                    <ActionButton action={revokeInvitation.bind(null, i.id)} label="Decline" variant="destructive" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Open invitations</CardTitle>
          <CardDescription>Invitations last 72 hours and work once.</CardDescription>
        </CardHeader>
        {sent.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open invitations.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sent.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>{i.email}</TableCell>
                  <TableCell>{access(i)}</TableCell>
                  <TableCell>{isExpired(i.expires_at) ? "Expired" : when(i.expires_at)}</TableCell>
                  <TableCell>
                    <ActionButton action={revokeInvitation.bind(null, i.id)} label="Revoke" variant="destructive" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}

export default function InvitationsPage() {
  return (
    <>
      <PageHeader title="Invitations" description="Access is by invitation only." />
      <Suspense fallback={<Loading />}>
        <Invitations />
      </Suspense>
    </>
  );
}
