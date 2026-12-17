import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Audit log · Admin" };

async function AuditLog() {
  await requireRole("admin");
  const supabase = await createClient();
  // RLS: admins only. The table is append-only for every role.
  const [{ data: entries }, { data: people }] = await Promise.all([
    supabase.from("audit_log").select("id, created_at, actor_id, action, entity, entity_id, ip, aal").order("created_at", { ascending: false }).limit(200),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const name = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When (Central)</TableHead>
            <TableHead>Who</TableHead>
            <TableHead>Action</TableHead>
            <TableHead>Target</TableHead>
            <TableHead>IP</TableHead>
            <TableHead>Level</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(entries ?? []).map((e) => (
            <TableRow key={e.id}>
              <TableCell className="whitespace-nowrap">{new Date(e.created_at).toLocaleString("en-US", { timeZone: "America/Chicago" })}</TableCell>
              <TableCell>{e.actor_id ? (name.get(e.actor_id) ?? e.actor_id) : "Anonymous"}</TableCell>
              <TableCell className="font-mono text-xs">{e.action}</TableCell>
              <TableCell>
                {e.entity}
                {e.entity_id ? `: ${name.get(e.entity_id) ?? e.entity_id}` : ""}
              </TableCell>
              <TableCell>{e.ip ? String(e.ip) : ""}</TableCell>
              <TableCell>{e.aal ?? ""}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

export default function AuditPage() {
  return (
    <>
      <PageHeader title="Audit log" description="The 200 most recent entries. Entries can't be edited or deleted." />
      <Suspense fallback={<Loading />}>
        <AuditLog />
      </Suspense>
    </>
  );
}
