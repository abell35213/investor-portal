/**
 * The review form's values <-> extraction fields. Pure, so it is unit-tested and shared by the
 * client form (display) and the server action (parsing). The database validates again
 * (private.validate_extraction_fields).
 */
import { centsToDollarInput, dollarsToCents } from "@/lib/deals/money";

import { SENSITIVE_NUMBER, type ExtractionFields, type FieldDef, type FieldValue } from "./fields";

export const valueName = (key: string) => `value_${key}`;
export const pageName = (key: string) => `page_${key}`;

/** What an input shows for a stored value. */
export function displayValue(def: FieldDef, field: FieldValue): string {
  if (!field) return "";
  if (def.kind === "cents" || def.kind === "signed_cents") return centsToDollarInput(Number(field.value));
  return String(field.value);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Parses every field; an empty value means "not on the document" (null). */
export function parseFieldForm(
  defs: readonly FieldDef[],
  get: (name: string) => string | null,
): { fields: ExtractionFields; errors: Record<string, string> } {
  const fields: ExtractionFields = {};
  const errors: Record<string, string> = {};
  for (const def of defs) {
    const raw = (get(valueName(def.key)) ?? "").trim();
    const pageRaw = (get(pageName(def.key)) ?? "").trim();
    if (raw === "") {
      fields[def.key] = null;
      continue;
    }
    let page: number | null = null;
    if (pageRaw !== "") {
      page = Number(pageRaw);
      if (!Number.isInteger(page) || page < 1 || page > 10000) {
        errors[pageName(def.key)] = "Enter a page number, or leave it empty.";
        continue;
      }
    }
    let value: number | string | null = null;
    switch (def.kind) {
      case "cents":
      case "signed_cents":
        value = dollarsToCents(raw, { allowNegative: def.kind === "signed_cents" });
        if (value === null) errors[valueName(def.key)] = "Enter an amount like 1,234.56.";
        break;
      case "date":
        value = validDate(raw) ? raw : null;
        if (value === null) errors[valueName(def.key)] = "Enter a date.";
        break;
      case "count": {
        const n = Number(raw);
        value = Number.isInteger(n) && n >= 0 && n <= 1000 ? n : null;
        if (value === null) errors[valueName(def.key)] = "Enter a whole number.";
        break;
      }
      case "text":
        if (raw.length > 120) errors[valueName(def.key)] = "Use at most 120 characters.";
        else if (SENSITIVE_NUMBER.test(raw)) errors[valueName(def.key)] = "Don't enter tax or account numbers.";
        else value = raw;
        break;
    }
    if (value !== null) fields[def.key] = { value, page };
  }
  return { fields, errors };
}

/** Only the fields whose value or page changed: an edit sends just these. */
export function changedFields(defs: readonly FieldDef[], current: ExtractionFields, next: ExtractionFields): ExtractionFields {
  const out: ExtractionFields = {};
  for (const def of defs) {
    const a = current[def.key] ?? null;
    const b = next[def.key] ?? null;
    if (a === null && b === null) continue;
    if (a === null || b === null || a.value !== b.value || (a.page ?? null) !== (b.page ?? null)) out[def.key] = b;
  }
  return out;
}
