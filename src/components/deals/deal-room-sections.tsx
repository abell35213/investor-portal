import { Check, Circle, CircleDot, Mail, MinusCircle, Phone } from "lucide-react";

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dayCount, formatDate } from "@/lib/deals/metrics";
import {
  MILESTONE_STATUS_LABEL,
  PARTY_LABEL,
  PARTY_LABEL_FOR_INVESTOR,
  STAGE_LABEL,
  type MilestoneStatus,
} from "@/lib/deals/stages";
import type { DealRoom } from "@/lib/server/deals";

type Audience = "investor" | "staff";

const STATUS_ICON: Record<MilestoneStatus, typeof Check> = {
  done: Check,
  current: CircleDot,
  pending: Circle,
  skipped: MinusCircle,
};

/** The deal's steps in order, with completion, start and target dates. */
export function Timeline({ deal, audience }: { deal: DealRoom; audience: Audience }) {
  const parties = audience === "investor" ? PARTY_LABEL_FOR_INVESTOR : PARTY_LABEL;
  return (
    <Card aria-labelledby="timeline-title">
      <CardHeader>
        <CardTitle id="timeline-title">Timeline</CardTitle>
        <CardDescription>Each step of your purchase, in order. Dates are targets until a step is done.</CardDescription>
      </CardHeader>
      <ol className="flex flex-col">
        {deal.milestones.map((m, i) => {
          const Icon = STATUS_ICON[m.status];
          const startedAt = m.status === "current" && m.stage === deal.stage ? deal.stage_entered_at : null;
          const last = i === deal.milestones.length - 1;
          return (
            <li key={m.id} className="relative flex gap-3 pb-5 last:pb-0" aria-current={m.status === "current" ? "step" : undefined}>
              {!last && <span className="absolute top-7 bottom-0 left-[0.6875rem] w-px bg-border" aria-hidden="true" />}
              <span
                className={
                  m.status === "done"
                    ? "z-10 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    : m.status === "current"
                      ? "z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-background text-primary"
                      : "z-10 flex size-6 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground"
                }
                aria-hidden="true"
              >
                <Icon className="size-3.5" strokeWidth={2.5} />
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className={m.status === "skipped" ? "font-medium text-muted-foreground line-through" : "font-medium"}>
                  {m.label}
                  <span className="sr-only">, {MILESTONE_STATUS_LABEL[m.status]}</span>
                </p>
                {m.investor_description && m.status !== "skipped" && (
                  <p className="text-sm text-muted-foreground">{m.investor_description}</p>
                )}
                <p className="text-sm">
                  {m.status === "done" && m.completed_on && <>Done {formatDate(m.completed_on)}</>}
                  {startedAt && <>Started {formatDate(startedAt)}</>}
                  {m.status !== "done" && m.status !== "skipped" && m.due_on && (
                    <>
                      {startedAt ? " · " : ""}Target {formatDate(m.due_on)}
                    </>
                  )}
                  {m.status === "skipped" && <>Not needed for this purchase</>}
                </p>
                {m.status !== "done" && m.status !== "skipped" && (
                  <p className="text-xs text-muted-foreground">Who: {parties[m.responsible]}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function actorLabel(role: DealRoom["events"][number]["actor_role"], audience: Audience): string {
  if (role === "agent") return audience === "investor" ? "your agent" : "the agent";
  if (role === "admin") return audience === "investor" ? "our team" : "an admin";
  return "the portal";
}

/** Stage changes, newest first, with how long each stage lasted. */
export function ActivityFeed({ deal, audience, now = new Date() }: { deal: DealRoom; audience: Audience; now?: Date }) {
  const first = deal.events.at(-1)?.id;
  return (
    <Card aria-labelledby="activity-title">
      <CardHeader>
        <CardTitle id="activity-title">Activity</CardTitle>
      </CardHeader>
      {deal.events.length === 0 ? (
        <p className="text-sm text-muted-foreground">Updates appear here as your purchase moves forward.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {deal.events.map((e) => {
            const end = e.exited_at ? Date.parse(e.exited_at) : now.getTime();
            const days = Math.max(0, Math.floor((end - Date.parse(e.entered_at)) / 86_400_000));
            return (
              <li key={e.id} className="flex flex-col gap-0.5 text-sm">
                <p className="font-medium">
                  {e.id === first ? `Deal started in ${STAGE_LABEL[e.stage]}` : `Moved to ${STAGE_LABEL[e.stage]}`}
                </p>
                <p className="text-muted-foreground">
                  <time dateTime={e.entered_at}>{formatDate(e.entered_at)}</time> by {actorLabel(e.actor_role, audience)}
                  {" · "}
                  {e.exited_at
                    ? `${days === 0 ? "Less than a day" : dayCount(days)} in this stage`
                    : days === 0
                      ? "Started today"
                      : `${dayCount(days)} so far`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** The deal's agent: name, email, phone. */
export function ContactCard({ deal }: { deal: DealRoom }) {
  return (
    <Card aria-labelledby="contact-title">
      <CardHeader>
        <CardTitle id="contact-title">Your contact</CardTitle>
      </CardHeader>
      {deal.contacts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          An agent will be assigned to this purchase soon. Until then, reply to any email from us and our team will help.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {deal.contacts.map((c) => (
            <li key={c.email} className="flex flex-col gap-1 text-sm">
              <p className="font-medium">{c.full_name}</p>
              <p className="text-muted-foreground">Agent</p>
              <a href={`mailto:${c.email}`} className="inline-flex min-h-6 items-center gap-2 underline underline-offset-4">
                <Mail className="size-4" aria-hidden="true" />
                {c.email}
              </a>
              {c.phone && (
                <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-6 items-center gap-2 underline underline-offset-4">
                  <Phone className="size-4" aria-hidden="true" />
                  {c.phone}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
