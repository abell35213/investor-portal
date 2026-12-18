/**
 * Document request reminders: an email on the due date and every 3 days after, until the
 * investor uploads (docs/SPEC.md, Phase 3). Days are counted in America/Chicago, where the
 * company works; the daily job may run at any hour and sends at most one reminder a day.
 */
import { centralDate, endOfDayCentral } from "@/lib/deals/metrics";

export const REMINDER_INTERVAL_DAYS = 3;

function dayNumber(isoDate: string): number {
  return Math.round(Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000);
}

/**
 * Whether a reminder is due today for a request waiting on an upload.
 * dueAt: the request's due time (null: no due date, no reminders).
 * lastRemindedOn: Central date of the last reminder sent, if any.
 */
export function reminderDue(dueAt: Date | string | null, now: Date, lastRemindedOn: string | null): boolean {
  if (!dueAt) return false;
  const today = centralDate(now);
  if (lastRemindedOn === today) return false;
  const daysPastDue = dayNumber(today) - dayNumber(centralDate(dueAt));
  return daysPastDue >= 0 && daysPastDue % REMINDER_INTERVAL_DAYS === 0;
}

/**
 * Upper bound for the daily job's query: the end of today in Central time. Due dates are stored
 * as 23:59:59 Central, which is already the next day in UTC, so a UTC-day cutoff would miss
 * requests due today. reminderDue() makes the final decision.
 */
export function reminderQueryCutoff(now: Date): string {
  return endOfDayCentral(centralDate(now));
}
