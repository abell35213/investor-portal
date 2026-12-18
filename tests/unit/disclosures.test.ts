import { describe, expect, it } from "vitest";

import { DISCLOSURES, pendingDisclosures } from "@/lib/disclosures";

describe("first-login disclosures", () => {
  it("lists the seven disclosures from docs/SPEC.md, each versioned", () => {
    expect(DISCLOSURES.map((d) => d.key)).toEqual([
      "historical_figures",
      "no_advice",
      "investment_risk",
      "agency_relationship",
      "ai_limitations",
      "electronic_records",
      "privacy_and_terms",
    ]);
    for (const d of DISCLOSURES) {
      expect(Number.isInteger(d.version) && d.version >= 1, d.key).toBe(true);
      expect(d.title.length, d.key).toBeGreaterThan(5);
      expect(d.body.length, d.key).toBeGreaterThan(40);
      expect(d.key).toMatch(/^[a-z][a-z0-9_]{2,80}$/); // the database's disclosure_key check
    }
  });

  it("covers the SPEC topics", () => {
    const text = DISCLOSURES.map((d) => `${d.title} ${d.body}`).join(" ");
    for (const phrase of ["not projections", "investment, tax or legal advice", "vacancy", "RECAD", "Working With a Real Estate Broker", "AI", "ESIGN", "Anthropic", "privacy policy"]) {
      expect(text, phrase).toContain(phrase);
    }
  });

  it("everything is pending for a new investor", () => {
    expect(pendingDisclosures([])).toHaveLength(DISCLOSURES.length);
  });

  it("nothing is pending once the current versions are accepted", () => {
    expect(pendingDisclosures(DISCLOSURES.map((d) => ({ disclosure_key: d.key, version: d.version })))).toEqual([]);
  });

  it("a new version makes that disclosure pending again", () => {
    const accepted = DISCLOSURES.map((d) => ({ disclosure_key: d.key, version: d.version }));
    const bumped = DISCLOSURES.map((d) => (d.key === "no_advice" ? { ...d, version: d.version + 1 } : d));
    expect(pendingDisclosures(accepted, bumped).map((d) => d.key)).toEqual(["no_advice"]);
  });

  it("an old version doesn't count for the current one", () => {
    const old = DISCLOSURES.map((d) => ({ disclosure_key: d.key, version: d.version - 1 }));
    expect(pendingDisclosures(old)).toHaveLength(DISCLOSURES.length);
  });
});
