import { describe, expect, it } from "vitest";

import { APPRAISAL_FIELDS, SETTLEMENT_FIELDS, needsFlagReview } from "@/lib/extractions/fields";
import { changedFields, displayValue, pageName, parseFieldForm, valueName } from "@/lib/extractions/form";

const form = (values: Record<string, string>) => (name: string) => values[name] ?? null;

describe("review form parsing", () => {
  it("reads dollars as cents, keeps pages and treats empty as not on the document", () => {
    const { fields, errors } = parseFieldForm(
      SETTLEMENT_FIELDS,
      form({
        [valueName("contract_price")]: "$165,000",
        [pageName("contract_price")]: "1",
        [valueName("cash_to_close")]: "-1,250.50",
        [valueName("closing_date")]: "2027-02-15",
        [valueName("lender")]: "Magnolia Mortgage",
      }),
    );
    expect(errors).toEqual({});
    expect(fields.contract_price).toEqual({ value: 16500000, page: 1 });
    expect(fields.cash_to_close).toEqual({ value: -125050, page: null });
    expect(fields.closing_date).toEqual({ value: "2027-02-15", page: null });
    expect(fields.loan_amount).toBeNull();
  });

  it("refuses bad amounts, dates, pages, counts and account numbers", () => {
    const { errors } = parseFieldForm(SETTLEMENT_FIELDS, form({
      [valueName("loan_amount")]: "twelve",
      [valueName("contract_price")]: "-5",
      [valueName("closing_date")]: "2027-02-30",
      [valueName("lender")]: "Account 004512345678",
      [valueName("title_company")]: "Delta Title",
      [pageName("title_company")]: "0",
    }));
    expect(Object.keys(errors).sort()).toEqual(
      [valueName("loan_amount"), valueName("contract_price"), valueName("closing_date"), valueName("lender"), pageName("title_company")].sort(),
    );
    const counts = parseFieldForm(APPRAISAL_FIELDS, form({ [valueName("comparable_count")]: "3.5" }));
    expect(counts.errors[valueName("comparable_count")]).toBe("Enter a whole number.");
  });

  it("sends only what changed", () => {
    const current = { contract_price: { value: 16500000, page: 1 }, loan_amount: null, lender: { value: "A", page: 2 } };
    const next = { contract_price: { value: 16500000, page: 1 }, loan_amount: { value: 1, page: null }, lender: { value: "A", page: 3 } };
    expect(changedFields(SETTLEMENT_FIELDS, current, next)).toEqual({ loan_amount: { value: 1, page: null }, lender: { value: "A", page: 3 } });
    expect(changedFields(SETTLEMENT_FIELDS, current, { ...current })).toEqual({});
  });

  it("shows cents as dollars in the inputs", () => {
    expect(displayValue(SETTLEMENT_FIELDS[0], { value: 16500050, page: 1 })).toBe("165000.50");
    expect(displayValue(SETTLEMENT_FIELDS[0], null)).toBe("");
  });

  it("needs the flagged-pages box only for instruction text and removed numbers", () => {
    expect(needsFlagReview([{ kind: "conflict", field: "loan_amount" }])).toBe(false);
    expect(needsFlagReview([{ kind: "instruction_text", pages: [2] }])).toBe(true);
    expect(needsFlagReview([{ kind: "sensitive_number_removed", field: "lender" }])).toBe(true);
  });
});
