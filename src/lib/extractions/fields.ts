/**
 * Extraction field definitions, shared by the AI schemas (src/lib/ai/schemas), the admin review
 * screen and its form validation. Mirrors private.extraction_field_kinds in
 * supabase/migrations/20261219153114_ai_extraction.sql: change both together, with a new
 * schema version.
 *
 * Every field is `{ value, page } | null`: null when the document doesn't show it. Money is in
 * integer cents.
 */

export type FieldKind = "cents" | "signed_cents" | "date" | "text" | "count";

export type FieldDef = {
  key: string;
  label: string;
  kind: FieldKind;
  /** Shown on the review screen under the field. */
  help?: string;
};

export const SETTLEMENT_SCHEMA_VERSION = "settlement.v1";
export const APPRAISAL_SCHEMA_VERSION = "appraisal.v1";
export const SCHEMA_VERSIONS = [SETTLEMENT_SCHEMA_VERSION, APPRAISAL_SCHEMA_VERSION] as const;
export type SchemaVersion = (typeof SCHEMA_VERSIONS)[number];

export const SETTLEMENT_FIELDS: readonly FieldDef[] = [
  { key: "contract_price", label: "Contract price", kind: "cents" },
  { key: "loan_amount", label: "Loan amount", kind: "cents" },
  { key: "cash_to_close", label: "Cash to close", kind: "signed_cents", help: "Negative when cash goes to the buyer. HUD-1 line 303." },
  { key: "total_closing_costs", label: "Total closing costs (buyer)", kind: "cents" },
  { key: "earnest_money_credit", label: "Earnest money credit", kind: "cents" },
  { key: "seller_credits", label: "Seller credits to buyer", kind: "cents" },
  { key: "prorations", label: "Net prorations (buyer)", kind: "signed_cents" },
  { key: "closing_date", label: "Closing date", kind: "date" },
  { key: "lender", label: "Lender", kind: "text" },
  { key: "title_company", label: "Title or settlement company", kind: "text" },
  { key: "buyer_total_debits", label: "Buyer total debits", kind: "cents", help: "ALTA: buyer debit total. HUD-1: line 120. CD: due from borrower at closing." },
  { key: "buyer_total_credits", label: "Buyer total credits", kind: "cents", help: "ALTA: buyer credit total. HUD-1: line 220. CD: paid already by or on behalf of borrower." },
  { key: "seller_total_debits", label: "Seller total debits", kind: "cents" },
  { key: "seller_total_credits", label: "Seller total credits", kind: "cents" },
];

export const APPRAISAL_FIELDS: readonly FieldDef[] = [
  { key: "appraised_value", label: "Appraised value", kind: "cents" },
  { key: "effective_date", label: "Effective date", kind: "date" },
  { key: "report_date", label: "Report date", kind: "date" },
  { key: "appraiser_name", label: "Appraiser", kind: "text" },
  { key: "market_rent", label: "Market rent (monthly)", kind: "cents", help: "From the rent schedule (1007 or the URAR rental section)." },
  { key: "comparable_count", label: "Number of comparables", kind: "count" },
];

export function fieldsFor(schemaVersion: string): readonly FieldDef[] {
  if (schemaVersion === SETTLEMENT_SCHEMA_VERSION) return SETTLEMENT_FIELDS;
  if (schemaVersion === APPRAISAL_SCHEMA_VERSION) return APPRAISAL_FIELDS;
  return [];
}

export type FieldValue = { value: number | string; page: number | null } | null;
export type ExtractionFields = Record<string, FieldValue>;

/** Form types the classifier can return (public.extraction_doc_type). */
export const EXTRACTION_DOC_TYPES = [
  "alta_settlement",
  "hud1",
  "closing_disclosure",
  "appraisal_1004_1007",
  "urar_uad36",
  "owner_statement",
  "other",
] as const;
export type ExtractionDocType = (typeof EXTRACTION_DOC_TYPES)[number];

export const EXTRACTION_DOC_TYPE_LABEL: Record<ExtractionDocType, string> = {
  alta_settlement: "ALTA settlement statement",
  hud1: "HUD-1 settlement statement",
  closing_disclosure: "Closing Disclosure",
  appraisal_1004_1007: "Appraisal (1004 with 1007 rent schedule)",
  urar_uad36: "Appraisal (redesigned URAR, UAD 3.6)",
  owner_statement: "Owner statement",
  other: "Other",
};

/** Which schema extracts a form; null = classified only (owner statements arrive in Phase 9). */
export function schemaForDocType(type: ExtractionDocType): SchemaVersion | null {
  if (type === "alta_settlement" || type === "hud1" || type === "closing_disclosure") return SETTLEMENT_SCHEMA_VERSION;
  if (type === "appraisal_1004_1007" || type === "urar_uad36") return APPRAISAL_SCHEMA_VERSION;
  return null;
}

/** Plain-English names of the database checks (private.run_extraction_checks). */
export const CHECK_LABEL: Record<string, string> = {
  buyer_debits_equal_credits: "Buyer debits equal buyer credits",
  seller_debits_equal_credits: "Seller debits equal seller credits",
  hud1_line_120_minus_220_equals_303: "Line 120 minus line 220 equals line 303",
  cd_due_minus_paid_equals_cash_to_close: "Due from borrower minus paid already equals cash to close",
  contract_price_matches_deal: "Contract price matches the deal record",
  effective_date_on_or_before_report_date: "Effective date is on or before the report date",
  market_rent_present_with_rent_schedule: "Market rent is present (a rent schedule was found)",
  no_conflicting_values: "Parts of the document agree",
};

/** Flags stored on an extraction. Codes only: never document text. */
export type ExtractionFlag =
  | { kind: "instruction_text"; pages?: number[]; field?: string }
  | { kind: "sensitive_number_removed"; field: string }
  | { kind: "conflict"; field: string };

/** Flags that need "I checked the flagged pages" before approval (mirrors approve_extraction). */
export function needsFlagReview(flags: readonly ExtractionFlag[]): boolean {
  return flags.some((f) => f.kind === "instruction_text" || f.kind === "sensitive_number_removed");
}

/** Same patterns as private.validate_extraction_fields: SSN-like or 9+ digit runs. */
export const SENSITIVE_NUMBER = /\d{3}-?\d{2}-?\d{4}|\d{9,}/;
