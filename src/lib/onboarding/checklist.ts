/**
 * The investor's onboarding checklist, one per investing entity (docs/SPEC.md "First login and
 * onboarding"): two-factor set, entity details, proof of funds, pre-approval letter, entity
 * documents, W-9, disclosures accepted. Pure, so the rules are unit-tested.
 */
import type { EntityType } from "@/lib/auth/roles";
import type { DocumentType, RequestStatus } from "@/lib/documents/types";

export type ChecklistStatus = "done" | "waiting" | "todo";

export type ChecklistItem = {
  key: "two_factor" | "entity_details" | "proof_of_funds" | "preapproval" | "entity_documents" | "w9" | "disclosures";
  label: string;
  status: ChecklistStatus;
  hint: string;
};

export type ChecklistInput = {
  /** Always true on a page the investor can reach (aal2 is required everywhere). */
  twoFactor: boolean;
  disclosuresAccepted: boolean;
  entity: { type: EntityType; legal_name: string; state: string; ein_last4: string | null };
  /** The entity's document requests. The newest of each type decides (created_at, ISO time). */
  requests: { doc_type: DocumentType; status: RequestStatus; created_at?: string }[];
  /** Clean documents of the entity the user can see (deal or entity level). */
  documents: { doc_type: DocumentType }[];
};

/** Individuals and joint owners have no formation documents and may not have an EIN. */
function isBusinessEntity(type: EntityType): boolean {
  return type === "llc" || type === "trust" || type === "sdira";
}

function documentStatus(type: DocumentType, input: ChecklistInput): ChecklistStatus {
  const requests = input.requests
    .filter((r) => r.doc_type === type)
    .sort((a, b) => (Date.parse(b.created_at ?? "") || 0) - (Date.parse(a.created_at ?? "") || 0));
  // The newest request decides: a fresh request (a W-9 refresh, say) reopens an item that was
  // approved before.
  const current = requests[0];
  if (!current) return input.documents.some((d) => d.doc_type === type) ? "done" : "todo";
  if (current.status === "approved") return "done";
  if (current.status === "submitted") return "waiting";
  return "todo";
}

export function onboardingChecklist(input: ChecklistInput): ChecklistItem[] {
  const business = isBusinessEntity(input.entity.type);
  const detailsComplete =
    input.entity.legal_name.trim() !== "" && /^[A-Z]{2}$/.test(input.entity.state) && (!business || !!input.entity.ein_last4);

  const items: ChecklistItem[] = [
    {
      key: "two_factor",
      label: "Two-factor sign-in",
      status: input.twoFactor ? "done" : "todo",
      hint: "An authenticator app protects your account.",
    },
    {
      key: "entity_details",
      label: "Entity details",
      status: detailsComplete ? "done" : "todo",
      hint: business ? "Legal name, state and the last 4 digits of the EIN." : "Legal name and state.",
    },
    {
      key: "proof_of_funds",
      label: "Proof of funds",
      status: documentStatus("proof_of_funds", input),
      hint: "A recent bank or brokerage statement, account numbers covered except the last 4.",
    },
    {
      key: "preapproval",
      label: "Pre-approval letter",
      status: documentStatus("preapproval", input),
      hint: "From your lender. Skip this if your agent confirms you're paying cash.",
    },
  ];
  if (business) {
    items.push({
      key: "entity_documents",
      label: "Entity documents",
      status: documentStatus("entity_document", input),
      hint: "Articles of organization or trust certificate, and the operating agreement.",
    });
  }
  items.push(
    {
      key: "w9",
      label: "W-9",
      status: documentStatus("w9", input),
      hint: "Cover your SSN or EIN except the last 4 digits.",
    },
    {
      key: "disclosures",
      label: "Disclosures accepted",
      status: input.disclosuresAccepted ? "done" : "todo",
      hint: "Reviewed when you first signed in.",
    },
  );
  return items;
}

export function checklistProgress(items: ChecklistItem[]): { done: number; total: number } {
  return { done: items.filter((i) => i.status === "done").length, total: items.length };
}
