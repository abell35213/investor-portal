import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { appraisalOutputV1 } from "@/lib/ai/schemas/appraisal.v1";
import { classifySchema } from "@/lib/ai/schemas/classify";
import { settlementOutputV1 } from "@/lib/ai/schemas/settlement.v1";
import { APPRAISAL_FIELDS, SETTLEMENT_FIELDS, type FieldDef } from "@/lib/extractions/fields";

const nulls = (defs: readonly FieldDef[]) => Object.fromEntries(defs.map((d) => [d.key, null]));
const none = { found: false, pages: [] };

describe("versioned extraction schemas", () => {
  it("accept every field as null (absent from the document)", () => {
    expect(settlementOutputV1.safeParse({ fields: nulls(SETTLEMENT_FIELDS), instruction_like_text: none }).success).toBe(true);
    expect(appraisalOutputV1.safeParse({ fields: nulls(APPRAISAL_FIELDS), rent_schedule_present: false, instruction_like_text: none }).success).toBe(true);
  });

  it("require every field to be present", () => {
    const fields: Record<string, unknown> = nulls(SETTLEMENT_FIELDS);
    delete fields.loan_amount;
    expect(settlementOutputV1.safeParse({ fields, instruction_like_text: none }).success).toBe(false);
  });

  it("require value and page, whole cents, real-looking dates and 1-based pages", () => {
    const parse = (field: unknown) =>
      settlementOutputV1.safeParse({ fields: { ...nulls(SETTLEMENT_FIELDS), contract_price: field }, instruction_like_text: none }).success;
    expect(parse({ value: 16500000, page: 1 })).toBe(true);
    expect(parse({ value: 165000.5, page: 1 })).toBe(false);
    expect(parse({ value: -1, page: 1 })).toBe(false);
    expect(parse({ value: 16500000, page: 0 })).toBe(false);
    expect(parse({ value: 16500000 })).toBe(false);
    const date = (value: string) =>
      settlementOutputV1.safeParse({ fields: { ...nulls(SETTLEMENT_FIELDS), closing_date: { value, page: 1 } }, instruction_like_text: none }).success;
    expect(date("2027-02-15")).toBe(true);
    expect(date("02/15/2027")).toBe(false);
  });

  it("allow a negative cash to close (cash to the buyer)", () => {
    const r = settlementOutputV1.safeParse({
      fields: { ...nulls(SETTLEMENT_FIELDS), cash_to_close: { value: -125000, page: 3 } },
      instruction_like_text: none,
    });
    expect(r.success).toBe(true);
  });

  it("become strict JSON schemas for structured outputs (no extra keys, every key required)", () => {
    for (const schema of [settlementOutputV1, appraisalOutputV1, classifySchema]) {
      const json = zodOutputFormat(schema).schema as { additionalProperties: boolean; required: string[]; properties: Record<string, unknown> };
      expect(json.additionalProperties).toBe(false);
      expect(json.required.sort()).toEqual(Object.keys(json.properties).sort());
    }
    const fields = (zodOutputFormat(settlementOutputV1).schema as { properties: { fields: { required: string[]; additionalProperties: boolean } } }).properties.fields;
    expect(fields.additionalProperties).toBe(false);
    expect(fields.required.sort()).toEqual(SETTLEMENT_FIELDS.map((d) => d.key).sort());
  });

  it("never ask for a tax, Social Security or account number", () => {
    const keys = [...SETTLEMENT_FIELDS, ...APPRAISAL_FIELDS].map((d) => d.key).join(" ");
    expect(keys).not.toMatch(/ssn|social|ein|tin|tax_id|account|routing|card|license/i);
  });
});

describe("the TypeScript field list matches the database", () => {
  const migrations = path.resolve(__dirname, "../../supabase/migrations");
  const sql = readdirSync(migrations)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => readFileSync(path.join(migrations, f), "utf8"))
    .join("\n");
  const kindsFor = (version: string) => {
    const block = new RegExp(`when '${version.replace(".", "\\.")}' then jsonb_build_object\\(([\\s\\S]*?)\\)\\s*(when|end)`).exec(sql);
    expect(block, version).not.toBeNull();
    return Object.fromEntries([...block![1].matchAll(/'(\w+)',\s*'(\w+)'/g)].map((m) => [m[1], m[2]]));
  };

  it("settlement.v1", () => {
    expect(kindsFor("settlement.v1")).toEqual(Object.fromEntries(SETTLEMENT_FIELDS.map((d) => [d.key, d.kind])));
  });

  it("appraisal.v1", () => {
    expect(kindsFor("appraisal.v1")).toEqual(Object.fromEntries(APPRAISAL_FIELDS.map((d) => [d.key, d.kind])));
  });
});
