import { describe, expect, it } from "vitest";

import {
  dayCount,
  daysInStage,
  defaultCrewExpiryDate,
  endOfDayCentral,
  lastActivityAt,
  nextStep,
  pipelineByStage,
  renovationAlerts,
  RENOVATION_ALERT_DAYS,
  updatedAgoLabel,
} from "@/lib/deals/metrics";
import { centsToDollarInput, dollarsToCents, formatCents } from "@/lib/deals/money";
import { DEAL_STAGES, STAGE_LABEL } from "@/lib/deals/stages";

const NOW = new Date("2026-12-18T18:00:00Z"); // noon in Central time

describe("stages", () => {
  it("follows the spec's order: tenant placed before closing", () => {
    expect(DEAL_STAGES).toEqual([
      "reserved",
      "financing_preapproved",
      "under_contract",
      "renovation",
      "leased",
      "appraisal",
      "clear_to_close",
      "closed",
      "managed",
    ]);
    expect(STAGE_LABEL.leased).toBe("Leased");
  });
});

describe("days in stage", () => {
  it("counts whole days since the stage began", () => {
    expect(daysInStage("2026-12-18T09:00:00Z", NOW)).toBe(0);
    expect(daysInStage("2026-12-17T17:59:00Z", NOW)).toBe(1);
    expect(daysInStage("2026-11-02T18:00:00Z", NOW)).toBe(46);
  });

  it("never goes negative with clock skew", () => {
    expect(daysInStage("2026-12-18T18:05:00Z", NOW)).toBe(0);
  });

  it("labels the count for people", () => {
    expect(dayCount(0)).toBe("Started today");
    expect(dayCount(1)).toBe("1 day");
    expect(dayCount(12)).toBe("12 days");
  });
});

describe("updated X days ago", () => {
  it("uses today, yesterday, then a day count", () => {
    expect(updatedAgoLabel("2026-12-18T10:00:00Z", NOW)).toBe("Updated today");
    expect(updatedAgoLabel("2026-12-17T12:00:00Z", NOW)).toBe("Updated yesterday");
    expect(updatedAgoLabel("2026-12-08T12:00:00Z", NOW)).toBe("Updated 10 days ago");
  });

  it("takes the latest of the deal and its timeline", () => {
    expect(lastActivityAt("2026-12-01T00:00:00Z", ["2026-12-05T00:00:00Z", "2026-12-03T00:00:00Z"])).toBe(
      "2026-12-05T00:00:00.000Z",
    );
    expect(lastActivityAt("2026-12-09T00:00:00Z", [])).toBe("2026-12-09T00:00:00.000Z");
  });
});

describe("next step", () => {
  const steps = [
    { label: "Reserved", sort_order: 10, status: "done", responsible: "investor", due_on: null },
    { label: "Financing", sort_order: 20, status: "skipped", responsible: "investor", due_on: null },
    { label: "Renovation", sort_order: 40, status: "current", responsible: "company", due_on: "2027-01-10" },
    { label: "Leased", sort_order: 50, status: "pending", responsible: "property_manager", due_on: null },
  ] as const;

  it("is the first step that is neither done nor skipped, in timeline order", () => {
    expect(nextStep([...steps].reverse())).toEqual(steps[2]);
  });

  it("is null when every step is finished", () => {
    expect(nextStep(steps.slice(0, 2))).toBeNull();
  });
});

describe("pipeline board", () => {
  const deals = [
    { id: "1", stage: "renovation", stage_entered_at: "2026-11-01T18:00:00Z" }, // 47 days
    { id: "2", stage: "renovation", stage_entered_at: "2026-12-08T18:00:00Z" }, // 10 days
    { id: "3", stage: "reserved", stage_entered_at: "2026-12-15T18:00:00Z" }, // 3 days
  ] as const;

  it("counts deals and averages days in stage, for every stage in order", () => {
    const board = pipelineByStage(deals, NOW);
    expect(board.map((c) => c.stage)).toEqual(DEAL_STAGES);
    expect(board.find((c) => c.stage === "renovation")).toMatchObject({ count: 2, averageDays: 28.5 });
    expect(board.find((c) => c.stage === "reserved")).toMatchObject({ count: 1, averageDays: 3 });
    expect(board.find((c) => c.stage === "closed")).toMatchObject({ count: 0, averageDays: null });
  });

  it("alerts on Renovation over 45 days only", () => {
    expect(RENOVATION_ALERT_DAYS).toBe(45);
    expect(renovationAlerts(deals, NOW)).toEqual([{ ...deals[0], days: 47 }]);
    // Exactly 45 days is not over 45.
    expect(renovationAlerts([{ id: "4", stage: "renovation", stage_entered_at: "2026-11-03T18:00:00Z" }], NOW)).toEqual([]);
    expect(renovationAlerts([{ id: "5", stage: "leased", stage_entered_at: "2026-01-01T00:00:00Z" }], NOW)).toEqual([]);
  });
});

describe("crew access end date", () => {
  it("defaults to Renovation complete + 7 days when renovation is finished", () => {
    expect(defaultCrewExpiryDate({ renovationCompletedAt: "2026-12-10T20:00:00Z", renovationDueOn: "2027-01-31", now: NOW })).toBe(
      "2026-12-17",
    );
  });

  it("otherwise uses the planned Renovation due date + 7 days", () => {
    expect(defaultCrewExpiryDate({ renovationCompletedAt: null, renovationDueOn: "2027-01-31", now: NOW })).toBe("2027-02-07");
  });

  it("falls back to 60 days from today without a due date", () => {
    expect(defaultCrewExpiryDate({ renovationCompletedAt: null, renovationDueOn: null, now: NOW })).toBe("2027-02-16");
  });

  it("ends access at the close of that day in Central time", () => {
    expect(endOfDayCentral("2027-01-15")).toBe("2027-01-16T05:59:59.000Z"); // CST, UTC-6
    expect(endOfDayCentral("2027-07-15")).toBe("2027-07-16T04:59:59.000Z"); // CDT, UTC-5
  });
});

describe("money in cents", () => {
  it.each([
    ["165000", 16500000],
    ["$165,000.50", 16500050],
    [" 1,234.5 ", 123450],
    ["0", 0],
  ])("parses %s", (input, cents) => {
    expect(dollarsToCents(input)).toBe(cents);
  });

  it.each(["", "abc", "12.345", "-5", "1e6"])("rejects %j", (input) => {
    expect(dollarsToCents(input)).toBeNull();
  });

  it("allows a negative amount only where asked (margin)", () => {
    expect(dollarsToCents("-2,500", { allowNegative: true })).toBe(-250000);
  });

  it("formats whole dollars and round-trips form values", () => {
    expect(formatCents(16500000)).toBe("$165,000");
    expect(formatCents(16500050)).toBe("$165,000.50");
    expect(centsToDollarInput(16500050)).toBe("165000.50");
    expect(centsToDollarInput(null)).toBe("");
  });
});
