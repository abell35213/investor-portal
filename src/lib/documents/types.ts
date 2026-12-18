/** Document types, audiences and labels. Mirrors the enums in supabase/migrations (Phase 3). */

export const DOCUMENT_TYPES = [
  "purchase_contract",
  "estimated_closing_statement",
  "closing_statement",
  "appraisal",
  "inspection",
  "insurance",
  "lease",
  "entity_document",
  "proof_of_funds",
  "preapproval",
  "w9",
  "tax",
  "owner_statement",
  "other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABEL: Record<DocumentType, string> = {
  purchase_contract: "Purchase contract",
  estimated_closing_statement: "Estimated closing statement",
  closing_statement: "Closing statement",
  appraisal: "Appraisal",
  inspection: "Inspection report",
  insurance: "Insurance",
  lease: "Lease",
  entity_document: "Entity documents",
  proof_of_funds: "Proof of funds",
  preapproval: "Pre-approval letter",
  w9: "W-9",
  tax: "Tax document",
  owner_statement: "Owner statement",
  other: "Other",
};

/**
 * W-9 and proof of funds hold tax and bank numbers. The portal accepts them only redacted to
 * the last 4 digits; only admins and the entity's owner or co-owner can read them; they never
 * go to AI; an admin can purge one that shows full numbers within 30 days (CLAUDE.md: never
 * store SSNs, full EINs or bank numbers).
 */
export const SENSITIVE_DOCUMENT_TYPES: readonly DocumentType[] = ["w9", "proof_of_funds"];
export function isSensitiveDocumentType(t: DocumentType): boolean {
  return SENSITIVE_DOCUMENT_TYPES.includes(t);
}

export const REDACTION_INSTRUCTIONS =
  "Before uploading, cover every digit of your Social Security number, EIN and bank or card account numbers except the last 4. " +
  "We can't accept a copy that shows full numbers.";

export const DOCUMENT_AUDIENCES = ["internal", "investor", "lender", "crew"] as const;
export type DocumentAudience = (typeof DOCUMENT_AUDIENCES)[number];
/** Audiences staff can upload to in Phase 3 (crew documents arrive with Phase 4). */
export const UPLOAD_AUDIENCES = ["investor", "lender", "internal"] as const;

export const AUDIENCE_LABEL: Record<DocumentAudience, string> = {
  internal: "Internal (company only)",
  investor: "Investor",
  lender: "Lender",
  crew: "Crew",
};

export type ScanStatus = "pending" | "clean" | "infected" | "rejected";
export const SCAN_STATUS_LABEL: Record<ScanStatus, string> = {
  pending: "Checking for viruses",
  clean: "Ready",
  infected: "Blocked: virus found",
  rejected: "Refused: not a PDF, JPEG or PNG under 25 MB",
};

export const REQUEST_STATUSES = ["open", "submitted", "approved", "rejected"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  open: "Needed",
  submitted: "Waiting for review",
  approved: "Approved",
  rejected: "Needs a new upload",
};

export const REJECT_REASONS = ["incomplete", "wrong_document", "illegible", "expired", "prohibited_content", "other"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  incomplete: "Incomplete",
  wrong_document: "Wrong document",
  illegible: "Hard to read",
  expired: "Out of date",
  prohibited_content: "Shows full SSN, EIN or account numbers",
  other: "Other",
};

/** A request still waiting for the investor to upload. */
export function needsUpload(status: RequestStatus): boolean {
  return status === "open" || status === "rejected";
}
