import { House } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { photoUrl } from "@/lib/renovation/display";
import { dayCount, daysInStage, lastActivityAt, nextStep, updatedAgoLabel } from "@/lib/deals/metrics";
import { PARTY_LABEL, PARTY_LABEL_FOR_INVESTOR, STAGE_LABEL } from "@/lib/deals/stages";
import type { DealSummary } from "@/lib/server/deals";

/**
 * One deal on the investor dashboard (and the agent's list). The whole card is a link to
 * the deal room; the title link is stretched over the card so there is one tab stop.
 * The cover photo (chosen by an admin) shows when there is one the user may see; otherwise a
 * placeholder. Its alt text describes the photo, not the link.
 */
export function DealCard({
  deal,
  href,
  audience,
  now = new Date(),
  cover = null,
}: {
  deal: DealSummary;
  href: string;
  audience: "investor" | "staff";
  now?: Date;
  cover?: { id: string; alt_text: string } | null;
}) {
  const property = deal.property;
  const step = nextStep(deal.milestones);
  const parties = audience === "investor" ? PARTY_LABEL_FOR_INVESTOR : PARTY_LABEL;
  const days = daysInStage(deal.stage_entered_at, now);
  const updated = lastActivityAt(
    deal.updated_at,
    deal.milestones.map((m) => m.updated_at),
  );
  const title = property ? property.address_line1 : "Property";

  return (
    <article className="relative flex flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm focus-within:ring-[3px] focus-within:ring-ring/50">
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element -- served through a permission-checked redirect
        <img src={photoUrl(cover.id, "thumb")} alt={cover.alt_text} loading="lazy" className="aspect-[16/7] w-full bg-muted object-cover" />
      ) : (
        <div className="flex aspect-[16/7] items-center justify-center bg-muted text-muted-foreground" aria-hidden="true">
          <House className="size-10" strokeWidth={1.5} />
        </div>
      )}
      <div className="flex flex-col gap-3 p-5">
        <div className="flex flex-col gap-1">
          <h3 className="text-lg leading-tight font-semibold">
            <Link href={href} className="after:absolute after:inset-0 focus-visible:outline-none">
              {title}
            </Link>
          </h3>
          {property && (
            <p className="text-sm text-muted-foreground">
              {property.city}, {property.state} {property.postal_code}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">{STAGE_LABEL[deal.stage]}</Badge>
          <span className="text-sm text-muted-foreground">
            {days === 0 ? `Entered ${STAGE_LABEL[deal.stage]} today` : `${dayCount(days)} in ${STAGE_LABEL[deal.stage]}`}
          </span>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Next step</dt>
          <dd>{step ? step.label : "All steps complete"}</dd>
          {step && (
            <>
              <dt className="text-muted-foreground">Who</dt>
              <dd>{parties[step.responsible]}</dd>
            </>
          )}
        </dl>
        <p className="text-xs text-muted-foreground">{updatedAgoLabel(updated, now)}</p>
      </div>
    </article>
  );
}
