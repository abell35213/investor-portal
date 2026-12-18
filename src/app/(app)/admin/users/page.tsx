import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/current-user";
import { ROLE_LABEL } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Users · Admin" };

async function Users() {
  await requireRole("admin");
  const supabase = await createClient();
  const { data: users } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, deactivated_at, last_mfa_at")
    .order("full_name");
  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Last two-factor sign-in</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(users ?? []).map((u) => (
            <TableRow key={u.id}>
              <TableCell>
                <Link href={`/admin/users/${u.id}`} className="min-h-6 font-medium underline underline-offset-4">
                  {u.full_name}
                </Link>
                <div className="text-muted-foreground">{u.email}</div>
              </TableCell>
              <TableCell>{ROLE_LABEL[u.role]}</TableCell>
              <TableCell>{u.deactivated_at ? <Badge variant="destructive">Deactivated</Badge> : <Badge>Active</Badge>}</TableCell>
              <TableCell>{u.last_mfa_at ? new Date(u.last_mfa_at).toLocaleString("en-US", { timeZone: "America/Chicago" }) : "Never"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

export default function UsersPage() {
  return (
    <>
      <PageHeader title="Users" description="Invite people from the Invitations page." />
      <Suspense fallback={<Loading />}>
        <Users />
      </Suspense>
    </>
  );
}
