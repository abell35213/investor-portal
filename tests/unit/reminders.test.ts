import { describe, expect, it } from "vitest";

import { reminderDue, reminderQueryCutoff } from "@/lib/documents/reminders";

// Due Jan 5, 2027 at end of day Central (06:00 UTC on Jan 6 in winter, CST = UTC-6).
const DUE = new Date("2027-01-06T05:59:59Z");
/** Noon Central on a January day. */
const on = (day: number) => new Date(Date.UTC(2027, 0, day, 18, 0, 0));

describe("document request reminders", () => {
  it("sends nothing without a due date or before it", () => {
    expect(reminderDue(null, on(10), null)).toBe(false);
    expect(reminderDue(DUE, on(4), null)).toBe(false);
  });

  it("sends on the due date and every 3 days after", () => {
    const sent = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14].filter((d) => reminderDue(DUE, on(d), null));
    expect(sent).toEqual([5, 8, 11, 14]);
  });

  it("sends at most once a Central calendar day", () => {
    expect(reminderDue(DUE, on(8), "2027-01-08")).toBe(false);
    expect(reminderDue(DUE, on(8), "2027-01-05")).toBe(true);
  });

  it("counts days in Central time, not UTC", () => {
    // 11:30 pm Central on Jan 7 is already Jan 8 in UTC: still not a reminder day.
    expect(reminderDue(DUE, new Date("2027-01-08T05:30:00Z"), null)).toBe(false);
    // 00:30 am Central on Jan 8 is a reminder day.
    expect(reminderDue(DUE, new Date("2027-01-08T06:30:00Z"), null)).toBe(true);
  });

  it("accepts the ISO string the database returns", () => {
    expect(reminderDue("2027-01-06T05:59:59+00:00", on(5), null)).toBe(true);
  });
});

describe("reminder query cutoff", () => {
  it("reaches the end of today in Central time, so a request due today is fetched on its due date", () => {
    // The daily job runs at 14:00 UTC (8 am Central). A request due Jan 5 is stored as
    // 23:59:59 Central = 05:59:59 UTC on Jan 6, after the end of the UTC day.
    const cutoff = reminderQueryCutoff(new Date("2027-01-05T14:00:00Z"));
    expect(cutoff).toBe("2027-01-06T05:59:59.000Z");
    expect(Date.parse(DUE.toISOString()) <= Date.parse(cutoff)).toBe(true);
    expect(reminderDue(DUE, new Date("2027-01-05T14:00:00Z"), null)).toBe(true);
  });

  it("follows daylight saving time", () => {
    expect(reminderQueryCutoff(new Date("2027-07-05T14:00:00Z"))).toBe("2027-07-06T04:59:59.000Z");
  });
});
