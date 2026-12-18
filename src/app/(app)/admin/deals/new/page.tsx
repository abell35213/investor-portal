import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { ENTITY_TYPE_LABEL } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { CreateDealForm } from "./create-deal-form";

export const metadata: Metadata = { title: "New deal · Admin" };

async function NewDeal({ searchParams }: { searchParams: PageProps<"/admin/deals/new">["searchParams"] }) {
  await requireRole("admin");
  const { property } = await searchParams;
  const supabase = await createClient();
  const [{ data: properties }, { data: entities }] = await Promise.all([
    supabase.from("properties").select("id, address_line1, city, state").order("address_line1"),
    supabase.from("investing_entities").select("id, legal_name, type").order("legal_name"),
  ]);
  if (!properties?.length || !entities?.length) {
    return (
      <Card>
        <p className="text-sm">
          A deal needs a property and an investing entity.{" "}
          {!properties?.length && (
            <Link href="/admin/properties" className="underline underline-offset-4">
              Add a property
            </Link>
          )}
          {!properties?.length && !entities?.length && " and "}
          {!entities?.length && (
            <Link href="/admin/entities" className="underline underline-offset-4">
              create an entity
            </Link>
          )}{" "}
          first.
        </p>
      </Card>
    );
  }
  return (
    <Card>
      <CreateDealForm
        properties={properties.map((p) => ({ id: p.id, label: `${p.address_line1}, ${p.city}, ${p.state}` }))}
        entities={entities.map((x) => ({ id: x.id, label: `${x.legal_name} (${ENTITY_TYPE_LABEL[x.type]})` }))}
        defaultPropertyId={typeof property === "string" ? property : undefined}
      />
      <p className="text-sm text-muted-foreground">
        The deal gets the standard timeline. Assign the agent and crew, adjust steps and enter internal numbers on the next page.
      </p>
    </Card>
  );
}

export default function NewDealPage({ searchParams }: PageProps<"/admin/deals/new">) {
  return (
    <>
      <PageHeader title="New deal" description="Pair a property with the investing entity that is buying it." />
      <Suspense fallback={<Loading />}>
        <NewDeal searchParams={searchParams} />
      </Suspense>
    </>
  );
}
