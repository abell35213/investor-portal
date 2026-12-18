import { describe, expect, it } from "vitest";

import { checklistProgress, onboardingChecklist, type ChecklistInput } from "@/lib/onboarding/checklist";

const base = (over: Partial<ChecklistInput> = {}): ChecklistInput => ({
  twoFactor: true,
  disclosuresAccepted: true,
  entity: { type: "llc", legal_name: "Magnolia Holdings LLC", state: "AL", ein_last4: "4821" },
  requests: [],
  documents: [],
  ...over,
});
const status = (input: ChecklistInput) => Object.fromEntries(onboardingChecklist(input).map((i) => [i.key, i.status]));

describe("onboarding checklist", () => {
  it("lists the seven SPEC items for a business entity, in order", () => {
    expect(onboardingChecklist(base()).map((i) => i.key)).toEqual([
      "two_factor",
      "entity_details",
      "proof_of_funds",
      "preapproval",
      "entity_documents",
      "w9",
      "disclosures",
    ]);
  });

  it("skips entity documents for individuals and joint owners, and needs no EIN from them", () => {
    for (const type of ["individual", "joint"] as const) {
      const items = onboardingChecklist(base({ entity: { type, legal_name: "Pat Example", state: "MS", ein_last4: null } }));
      expect(items.map((i) => i.key)).not.toContain("entity_documents");
      expect(items.find((i) => i.key === "entity_details")?.status).toBe("done");
    }
  });

  it("needs the EIN's last 4 for an LLC, trust or IRA", () => {
    expect(status(base({ entity: { type: "trust", legal_name: "T", state: "AL", ein_last4: null } })).entity_details).toBe("todo");
  });

  it("follows the document requests: open -> todo, submitted -> waiting, approved -> done, rejected -> todo", () => {
    const s = status(
      base({
        requests: [
          { doc_type: "proof_of_funds", status: "approved" },
          { doc_type: "preapproval", status: "submitted" },
          { doc_type: "w9", status: "rejected" },
          { doc_type: "entity_document", status: "open" },
        ],
      }),
    );
    expect(s).toMatchObject({ proof_of_funds: "done", preapproval: "waiting", w9: "todo", entity_documents: "todo" });
  });

  it("follows the newest request of a type: a new request reopens an item approved before", () => {
    const s = status(
      base({
        requests: [
          { doc_type: "w9", status: "approved", created_at: "2026-01-10T00:00:00Z" },
          { doc_type: "w9", status: "open", created_at: "2026-12-01T00:00:00Z" },
        ],
      }),
    );
    expect(s.w9).toBe("todo");
  });

  it("follows the newest request of a type: a new approval completes an item rejected before", () => {
    const s = status(
      base({
        requests: [
          { doc_type: "w9", status: "approved", created_at: "2026-12-01T00:00:00Z" },
          { doc_type: "w9", status: "rejected", created_at: "2026-01-10T00:00:00Z" },
        ],
      }),
    );
    expect(s.w9).toBe("done");
  });

  it("counts a clean document on file when nothing was requested", () => {
    expect(status(base({ documents: [{ doc_type: "w9" }] })).w9).toBe("done");
    // ...but an open request for it still needs an upload.
    expect(status(base({ documents: [{ doc_type: "w9" }], requests: [{ doc_type: "w9", status: "open" }] })).w9).toBe("todo");
  });

  it("reports progress", () => {
    const items = onboardingChecklist(base({ requests: [{ doc_type: "w9", status: "approved" }] }));
    expect(checklistProgress(items)).toEqual({ done: 4, total: 7 });
  });
});
