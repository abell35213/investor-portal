import "server-only";

import { z } from "zod";

import { SETTLEMENT_FIELDS, SETTLEMENT_SCHEMA_VERSION } from "@/lib/extractions/fields";

import { fieldSchema, instructionReport } from "./field";

/** Versioned: a change to the fields needs settlement.v2 and a matching migration. */
export const SETTLEMENT_VERSION = SETTLEMENT_SCHEMA_VERSION;

const D: Record<string, string> = {
  contract_price: "Contract sales price.",
  loan_amount: "New loan amount for the buyer.",
  cash_to_close:
    "Cash due from the buyer at closing (ALTA: balance due from buyer; HUD-1: line 303; Closing Disclosure: Cash to Close).",
  total_closing_costs: "Total closing costs paid by the buyer (HUD-1 line 1400 borrower column; CD: Total Closing Costs J).",
  earnest_money_credit: "Earnest money or deposit credited to the buyer.",
  seller_credits: "Seller credits to the buyer, total.",
  prorations: "Net tax and other prorations on the buyer side; negative if credited to the buyer.",
  closing_date: "Closing or settlement date.",
  lender: "Lender's company name. A company name only, never an account or loan number.",
  title_company: "Title or settlement agent company name.",
  buyer_total_debits:
    "ALTA: total of the buyer/borrower debit column. HUD-1: line 120, gross amount due from borrower. Closing Disclosure: Due from Borrower at Closing (K).",
  buyer_total_credits:
    "ALTA: total of the buyer/borrower credit column. HUD-1: line 220, total paid by/for borrower. Closing Disclosure: Paid Already by or on Behalf of Borrower at Closing (L).",
  seller_total_debits: "ALTA only: total of the seller debit column. Null on HUD-1 and Closing Disclosure.",
  seller_total_credits: "ALTA only: total of the seller credit column. Null on HUD-1 and Closing Disclosure.",
};

export const settlementFieldsV1 = z.object(
  Object.fromEntries(SETTLEMENT_FIELDS.map((def) => [def.key, fieldSchema(def, D[def.key])])),
);

export const settlementOutputV1 = z.object({
  fields: settlementFieldsV1,
  instruction_like_text: instructionReport,
});
export type SettlementOutputV1 = z.infer<typeof settlementOutputV1>;
