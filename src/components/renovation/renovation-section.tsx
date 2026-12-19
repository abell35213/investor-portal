import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PhotoPhase } from "@/lib/photos/sizing";
import { listPhotos, listPropertySystems, listScopeChecklist } from "@/lib/server/renovation";

import { PhotoGallery } from "./photo-gallery";
import { ScopeChecklist } from "./scope-checklist";
import { SystemsTable } from "./systems-table";

/**
 * The deal room's renovation section: scope by room (no costs), systems and warranties, and the
 * photo gallery. Reads use the user's session, so RLS decides what each person sees; the page
 * leaves this section out for viewers, whom the database refuses anyway.
 */
export async function RenovationSection({ dealId, propertyId, now }: { dealId: string; propertyId: string; now: Date }) {
  const [scope, systems, photos] = await Promise.all([listScopeChecklist(dealId), listPropertySystems(propertyId), listPhotos(propertyId)]);
  const gallery = photos.map((p) => ({
    id: p.id,
    phase: p.phase as PhotoPhase,
    room: p.room,
    alt_text: p.alt_text,
    pair_id: p.pair_id,
    created_at: p.created_at,
    width: p.width,
    height: p.height,
  }));

  return (
    <section aria-labelledby="renovation-title" className="flex flex-col gap-6">
      <h2 id="renovation-title" className="text-xl font-semibold">
        Renovation
      </h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <ScopeChecklist items={scope} />
        <SystemsTable systems={systems} now={now} />
      </div>
      <Card aria-labelledby="photos-title">
        <CardHeader>
          <CardTitle id="photos-title">Photos</CardTitle>
          <CardDescription>Taken by the renovation crew. Choose a photo to see it larger.</CardDescription>
        </CardHeader>
        <PhotoGallery photos={gallery} />
      </Card>
    </section>
  );
}
