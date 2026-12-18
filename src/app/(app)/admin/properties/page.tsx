import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/current-user";
import { STAGE_LABEL } from "@/lib/deals/stages";
import { createClient } from "@/lib/supabase/server";

import { CreatePropertyForm } from "./create-property-form";

export const metadata: Metadata = { title: "Properties · Admin" };

async function Properties() {
  await requireRole("admin");
  const supabase = await createClient();
  const { data: properties, error } = await supabase
    .from("properties")
    .select("id, address_line1, city, state, postal_code, beds, baths, sqft, deals!deals_property_id_org_id_fkey(id, stage)")
    .order("created_at", { ascending: false });
  if (error) throw new Error(`loading properties failed: ${error.message}`);
  if (!properties.length) return <p className="text-sm text-muted-foreground">No properties yet. Add the first one below.</p>;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Address</TableHead>
            <TableHead scope="col">Home</TableHead>
            <TableHead scope="col">Deal</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {properties.map((p) => (
            <TableRow key={p.id}>
              <TableCell>
                {p.address_line1}
                <span className="block text-muted-foreground">
                  {p.city}, {p.state} {p.postal_code}
                </span>
              </TableCell>
              <TableCell>{p.beds != null ? `${p.beds} bd · ${p.baths ?? "?"} ba${p.sqft ? ` · ${p.sqft.toLocaleString("en-US")} sq ft` : ""}` : ""}</TableCell>
              <TableCell>
                {p.deals.length ? (
                  p.deals.map((d) => (
                    <Link key={d.id} href={`/admin/deals/${d.id}`} className="block min-h-6 underline underline-offset-4">
                      {STAGE_LABEL[d.stage]}
                    </Link>
                  ))
                ) : (
                  <Link href={`/admin/deals/new?property=${p.id}`} className="min-h-6 underline underline-offset-4">
                    Start a deal
                  </Link>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default function PropertiesPage() {
  return (
    <>
      <PageHeader title="Properties" description="Houses the company sells to investors." />
      <Suspense fallback={<Loading />}>
        <Properties />
      </Suspense>
      <Card aria-labelledby="add-property">
        <CardHeader>
          <CardTitle id="add-property">Add a property</CardTitle>
        </CardHeader>
        <Suspense fallback={null}>
          <AdminOnly>
            <CreatePropertyForm />
          </AdminOnly>
        </Suspense>
      </Card>
    </>
  );
}

async function AdminOnly({ children }: { children: ReactNode }) {
  await requireRole("admin");
  return children;
}
