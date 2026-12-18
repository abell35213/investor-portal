/**
 * Pure deal arithmetic for the dashboard, deal room and pipeline board. No I/O, so it
 * is unit-tested directly (tests/unit/deal-metrics.test.ts). Dates are compared in UTC
 * milliseconds; calendar dates are taken in the company's time zone (America/Chicago).
 */
import { DEAL_STAGES, type DealStage, type MilestoneParty, type MilestoneStatus } from "./stages";

export const TIME_ZONE = "America/Chicago";
export const RENOVATION_ALERT_DAYS = 45;
export const CREW_GRACE_DAYS = 7;
export const CREW_FALLBACK_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;
type DateLike = string | Date;
const ms = (d: DateLike) => (typeof d === "string" ? Date.parse(d) : d.getTime());

/** Whole days from `from` to `now`, never negative. */
export function daysInStage(stageEnteredAt: DateLike, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - ms(stageEnteredAt)) / DAY_MS));
}

export function dayCount(days: number): string {
  if (days <= 0) return "Started today";
  return days === 1 ? "1 day" : `${days} days`;
}

/** The latest of the deal's own update time and any timeline change. ISO string. */
export function lastActivityAt(dealUpdatedAt: DateLike, timelineTimes: DateLike[]): string {
  const latest = Math.max(ms(dealUpdatedAt), ...timelineTimes.map(ms));
  return new Date(latest).toISOString();
}

export function updatedAgoLabel(lastActivity: DateLike, now: Date = new Date()): string {
  const days = daysInStage(lastActivity, now);
  if (days === 0) return "Updated today";
  if (days === 1) return "Updated yesterday";
  return `Updated ${days} days ago`;
}

export type StepLike = {
  label: string;
  sort_order: number;
  status: MilestoneStatus;
  responsible: MilestoneParty;
  due_on: string | null;
};

/** The first step in timeline order that is neither done nor skipped; null when all are. */
export function nextStep<T extends StepLike>(steps: readonly T[]): T | null {
  const open = [...steps]
    .sort((a, b) => a.sort_order - b.sort_order)
    .find((s) => s.status !== "done" && s.status !== "skipped");
  return open ?? null;
}

export type StageDeal = { id: string; stage: DealStage; stage_entered_at: string };

export type PipelineColumn<T extends StageDeal> = {
  stage: DealStage;
  count: number;
  /** Mean whole days the deals now in this stage have spent in it; null when empty. */
  averageDays: number | null;
  deals: (T & { days: number })[];
};

export function pipelineByStage<T extends StageDeal>(deals: readonly T[], now: Date = new Date()): PipelineColumn<T>[] {
  return DEAL_STAGES.map((stage) => {
    const inStage = deals
      .filter((d) => d.stage === stage)
      .map((d) => ({ ...d, days: daysInStage(d.stage_entered_at, now) }))
      .sort((a, b) => b.days - a.days);
    const total = inStage.reduce((sum, d) => sum + d.days, 0);
    return {
      stage,
      count: inStage.length,
      averageDays: inStage.length ? Math.round((total / inStage.length) * 10) / 10 : null,
      deals: inStage,
    };
  });
}

/** Deals in Renovation for more than 45 days (docs/SPEC.md stuck-deal alert). */
export function renovationAlerts<T extends StageDeal>(deals: readonly T[], now: Date = new Date()): (T & { days: number })[] {
  return deals
    .filter((d) => d.stage === "renovation")
    .map((d) => ({ ...d, days: daysInStage(d.stage_entered_at, now) }))
    .filter((d) => d.days > RENOVATION_ALERT_DAYS)
    .sort((a, b) => b.days - a.days);
}

/** Calendar date (YYYY-MM-DD) of an instant in Central time. */
export function centralDate(d: DateLike): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(ms(d)),
  );
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Default crew access end date (docs/SPEC.md: Renovation complete + 7 days):
 *   renovation finished -> its completion + 7 days;
 *   else its planned due date + 7 days;
 *   else 60 days from today (the admin should set a due date).
 * When the deal later leaves Renovation, the database moves defaulted assignments to
 * completion + 7 days on its own.
 */
export function defaultCrewExpiryDate(input: {
  renovationCompletedAt: DateLike | null;
  renovationDueOn: string | null;
  now?: Date;
}): string {
  if (input.renovationCompletedAt) return addDays(centralDate(input.renovationCompletedAt), CREW_GRACE_DAYS);
  if (input.renovationDueOn) return addDays(input.renovationDueOn, CREW_GRACE_DAYS);
  return addDays(centralDate(input.now ?? new Date()), CREW_FALLBACK_DAYS);
}

/** UTC offset of Central time on a date, in minutes (e.g. -360 in winter, -300 in summer). */
function centralOffsetMinutes(at: Date): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(part ?? "");
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3]));
}

/** 23:59:59 Central on the given calendar date, as an ISO instant. */
export function endOfDayCentral(isoDate: string): string {
  const naive = new Date(`${isoDate}T23:59:59Z`);
  const offset = centralOffsetMinutes(naive);
  return new Date(naive.getTime() - offset * 60 * 1000).toISOString();
}

export function formatDate(d: DateLike | null | undefined): string {
  if (!d) return "";
  // A bare date (YYYY-MM-DD) is a calendar date; show it as is, not shifted by time zone.
  const value = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : new Date(ms(d));
  const zone = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? "UTC" : TIME_ZONE;
  return value.toLocaleDateString("en-US", { timeZone: zone, month: "short", day: "numeric", year: "numeric" });
}
