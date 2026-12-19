import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/components/action-form";
import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { formatDate } from "@/lib/deals/metrics";
import { centsToDollarInput, formatCents } from "@/lib/deals/money";
import { DOCUMENT_TYPE_LABEL } from "@/lib/documents/types";
import { PHASE_LABEL, type PhotoPhase } from "@/lib/photos/sizing";
import { groupByRoom, photoUrl, SCOPE_STATUS_LABEL, SYSTEM_LABEL, warrantyMonthsLabel, type PropertySystem } from "@/lib/renovation/display";
import { formatAddress, getDealRoom } from "@/lib/server/deals";
import { listDealDocuments } from "@/lib/server/documents";
import { listPhotos, listPropertySystems, listScopeChecklist } from "@/lib/server/renovation";
import { getPlannedCosts } from "@/lib/server/scope-costs";

import { deletePhotoAction, deleteScopeItem, deleteSystem, setCoverAction, unpairPhotosAction } from "./actions";
import { ConfirmAction, PairPhotosForm, RelabelPhotoForm, ScopeItemForm, SystemForm } from "./renovation-forms";

export const metadata: Metadata = { title: "Renovation · Admin" };

const SCAN_LABEL: Record<string, string> = { pending: "Being checked", clean: "Checked", infected: "Failed virus check", rejected: "Refused" };

function photoLabel(p: { phase: string; room: string | null; created_at: string }) {
  return `${PHASE_LABEL[p.phase as PhotoPhase]}${p.room ? ` · ${p.room}` : ""} · ${formatDate(p.created_at)}`;
}

async function ManageRenovation({ params }: { params: PageProps<"/admin/deals/[id]/renovation">["params"] }) {
  await requireRole("admin");
  const { id } = await params;
  const deal = await getDealRoom(id);
  const [scope, costs, systems, photos, documents] = await Promise.all([
    listScopeChecklist(deal.id),
    getPlannedCosts(deal.id),
    listPropertySystems(deal.property_id),
    listPhotos(deal.property_id, { includeUnchecked: true }),
    listDealDocuments(deal.id),
  ]);
  const plannedTotal = [...costs.values()].reduce<number>((sum, c) => sum + (c ?? 0), 0);
  const warrantyDocs = documents
    .filter((d) => d.audience !== "internal" && d.scan_status === "clean")
    .map((d) => ({ id: d.id, label: `${DOCUMENT_TYPE_LABEL[d.doc_type]}: ${d.file_name} (v${d.version})` }));
  const clean = photos.filter((p) => p.scan_status === "clean");
  const unpaired = clean.filter((p) => !p.pair_id);
  const pairs = [...new Set(clean.filter((p) => p.pair_id).map((p) => p.pair_id!))].map((pairId) => ({
    pairId,
    photos: clean.filter((p) => p.pair_id === pairId),
  }));
  const p = deal.property;

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={`/admin/deals/${deal.id}`} className="min-h-6 w-fit text-sm underline underline-offset-4">
          Back to the deal
        </Link>
        <PageHeader title={`Renovation: ${p?.address_line1 ?? "Deal"}`} description={`${p ? formatAddress(p) : ""} · ${deal.entity?.legal_name ?? ""}`} />
        <Link href={`/deals/${deal.id}`} className="min-h-6 w-fit text-sm underline underline-offset-4">
          See what the investor sees
        </Link>
      </div>

      <Card aria-labelledby="scope-admin">
        <CardHeader>
          <CardTitle id="scope-admin">Scope</CardTitle>
          <CardDescription>
            Investors see room, work, status and warranty. Planned costs stay here
            {costs.size > 0 ? ` (total planned ${formatCents(plannedTotal)})` : ""}.
          </CardDescription>
        </CardHeader>
        <div className="flex flex-col gap-6">
          {groupByRoom(scope).map((group) => (
            <section key={group.room} aria-label={group.room} className="flex flex-col gap-2">
              <h3 className="font-semibold">{group.room}</h3>
              <ul className="flex flex-col gap-2">
                {group.items.map((item) => {
                  const cost = costs.get(item.id) ?? null;
                  return (
                    <li key={item.id} className="flex flex-col gap-2 rounded-md border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">{item.description}</p>
                          <p className="text-sm text-muted-foreground">
                            {item.category} · {SCOPE_STATUS_LABEL[item.status]}
                            {item.warranty_months !== null && ` · ${warrantyMonthsLabel(item.warranty_months)}`}
                            {` · Planned ${cost === null ? "not set" : formatCents(cost)}`}
                          </p>
                        </div>
                        <ConfirmAction action={deleteScopeItem.bind(null, deal.id, item.id)} label="Delete" confirmText={`Delete "${item.description}"?`} />
                      </div>
                      <details>
                        <summary className="min-h-6 cursor-pointer text-sm underline underline-offset-4">Edit</summary>
                        <div className="pt-3">
                          <ScopeItemForm
                            dealId={deal.id}
                            propertyId={deal.property_id}
                            scopeItemId={item.id}
                            idPrefix={`scope-${item.id}`}
                            values={{
                              room: item.room,
                              category: item.category,
                              description: item.description,
                              status: item.status,
                              warrantyMonths: item.warranty_months?.toString() ?? "",
                              plannedCost: centsToDollarInput(cost),
                              sortOrder: item.sort_order.toString(),
                            }}
                          />
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <details className="rounded-md border p-3" open={scope.length === 0}>
            <summary className="min-h-6 cursor-pointer font-medium">Add a work item</summary>
            <div className="pt-3">
              <ScopeItemForm dealId={deal.id} propertyId={deal.property_id} idPrefix="scope-new" />
            </div>
          </details>
        </div>
      </Card>

      <Card aria-labelledby="systems-admin">
        <CardHeader>
          <CardTitle id="systems-admin">Systems and warranties</CardTitle>
          <CardDescription>Belong to the property, so they carry over to any later deal on it.</CardDescription>
        </CardHeader>
        <ul className="flex flex-col gap-2">
          {systems.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 rounded-md border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{SYSTEM_LABEL[s.system as PropertySystem]}</p>
                  <p className="text-sm text-muted-foreground">
                    {[s.install_year && `Installed ${s.install_year}`, s.make_model, s.warranty_expires_at && `Warranty until ${formatDate(s.warranty_expires_at)}`]
                      .filter(Boolean)
                      .join(" · ") || "No details yet"}
                  </p>
                </div>
                <ConfirmAction action={deleteSystem.bind(null, deal.id, s.id)} label="Delete" confirmText={`Delete the ${SYSTEM_LABEL[s.system as PropertySystem].toLowerCase()} entry?`} />
              </div>
              <details>
                <summary className="min-h-6 cursor-pointer text-sm underline underline-offset-4">Edit</summary>
                <div className="pt-3">
                  <SystemForm
                    dealId={deal.id}
                    propertyId={deal.property_id}
                    systemId={s.id}
                    idPrefix={`system-${s.id}`}
                    documents={warrantyDocs}
                    values={{
                      system: s.system as PropertySystem,
                      installYear: s.install_year?.toString() ?? "",
                      makeModel: s.make_model ?? "",
                      warrantyExpiresAt: s.warranty_expires_at ?? "",
                      warrantyDocId: s.warranty_doc_id ?? "",
                      notes: s.notes ?? "",
                    }}
                  />
                </div>
              </details>
            </li>
          ))}
        </ul>
        <details className="mt-3 rounded-md border p-3" open={systems.length === 0}>
          <summary className="min-h-6 cursor-pointer font-medium">Add a system</summary>
          <div className="pt-3">
            <SystemForm dealId={deal.id} propertyId={deal.property_id} idPrefix="system-new" documents={warrantyDocs} />
          </div>
        </details>
      </Card>

      <Card aria-labelledby="photos-admin">
        <CardHeader>
          <CardTitle id="photos-admin">Photos</CardTitle>
          <CardDescription>
            Relabel, choose the cover for the investor&apos;s dashboard, pair before and after, or delete. Photos appear to investors once checked.
          </CardDescription>
        </CardHeader>
        {photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">No photos yet. Crew add them from their phones.</p>
        ) : (
          <div className="flex flex-col gap-6">
            <section aria-labelledby="pairs-admin" className="flex flex-col gap-3">
              <h3 id="pairs-admin" className="font-semibold">
                Before and after pairs
              </h3>
              {pairs.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {pairs.map((pair) => (
                    <li key={pair.pairId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <span>{pair.photos.map(photoLabel).join("  ↔  ")}</span>
                      <ActionButton action={unpairPhotosAction.bind(null, deal.id, pair.pairId)} label="Unpair" pendingLabel="Unpairing…" />
                    </li>
                  ))}
                </ul>
              )}
              <PairPhotosForm
                dealId={deal.id}
                befores={unpaired.filter((x) => x.phase === "before").map((x) => ({ id: x.id, label: photoLabel(x) }))}
                afters={unpaired.filter((x) => x.phase === "after").map((x) => ({ id: x.id, label: photoLabel(x) }))}
              />
            </section>

            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {photos.map((photo) => (
                <li key={photo.id} className="flex flex-col gap-3 rounded-md border p-3" data-testid="admin-photo">
                  {photo.scan_status === "clean" ? (
                    // eslint-disable-next-line @next/next/no-img-element -- served through a permission-checked redirect
                    <img src={photoUrl(photo.id, "thumb")} alt={photo.alt_text} loading="lazy" className="aspect-[4/3] w-full rounded-md bg-muted object-cover" />
                  ) : (
                    <div className="flex aspect-[4/3] items-center justify-center rounded-md bg-muted text-sm text-muted-foreground">
                      {SCAN_LABEL[photo.scan_status]}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Badge>{PHASE_LABEL[photo.phase as PhotoPhase]}</Badge>
                    {photo.is_cover && <Badge variant="default">Cover</Badge>}
                    {photo.pair_id && <Badge variant="outline">Paired</Badge>}
                    {photo.scan_status !== "clean" && <Badge variant="destructive">{SCAN_LABEL[photo.scan_status]}</Badge>}
                    {photo.ai_room && <Badge variant="outline">Suggested room: {photo.ai_room}</Badge>}
                  </div>
                  <p className="text-sm">{photo.alt_text}</p>
                  <details>
                    <summary className="min-h-6 cursor-pointer text-sm underline underline-offset-4">Relabel</summary>
                    <div className="pt-3">
                      <RelabelPhotoForm dealId={deal.id} photoId={photo.id} values={{ phase: photo.phase as PhotoPhase, room: photo.room ?? "", altText: photo.alt_text }} />
                    </div>
                  </details>
                  <div className="flex flex-wrap gap-2">
                    {photo.scan_status === "clean" && !photo.is_cover && (
                      <ActionButton action={setCoverAction.bind(null, deal.id, photo.id)} label="Make cover" pendingLabel="Setting…" />
                    )}
                    <ConfirmAction action={deletePhotoAction.bind(null, deal.id, photo.id)} label="Delete" confirmText="Delete this photo and its files?" />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </>
  );
}

export default function AdminRenovationPage({ params }: PageProps<"/admin/deals/[id]/renovation">) {
  return (
    <Suspense fallback={<Loading />}>
      <ManageRenovation params={params} />
    </Suspense>
  );
}
