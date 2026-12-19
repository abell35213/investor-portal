import "server-only";

import type { ExtractionFields, FieldValue } from "@/lib/extractions/fields";

import type { PipelineResult } from "./pipeline";

/**
 * Field-level scoring for `npm run eval:extract` (scripts/eval-extract.ts). Expected answers
 * live in evals/expected/*.json, written by hand for real documents and by
 * scripts/evals/make-synthetic.mjs for the synthetic ones.
 */

export type ExpectedSection = {
  doc_type: string;
  page_start: number;
  page_end: number;
  schema_version: string;
  rent_schedule_detected?: boolean;
  fields: ExtractionFields;
};

export type ExpectedDocument = {
  file: string;
  mime_type: string;
  pages: number;
  sections: ExpectedSection[];
  /** Flag kinds the document must raise (e.g. "instruction_text"); any other such flag is wrong. */
  flags: string[];
};

export type FieldScore = {
  file: string;
  docType: string;
  field: string;
  valueCorrect: boolean;
  /** null when the page isn't scored (no expected value, or the value is wrong). */
  pageCorrect: boolean | null;
};

export type DocumentScore = {
  file: string;
  fields: FieldScore[];
  classificationCorrect: boolean;
  flagsCorrect: boolean;
  error: string | null;
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/[.,]+$/, "").trim();

export function sameValue(expected: FieldValue, actual: FieldValue | undefined): boolean {
  if (expected === null) return actual === null || actual === undefined;
  if (!actual) return false;
  if (typeof expected.value === "string" && typeof actual.value === "string") return norm(expected.value) === norm(actual.value);
  return expected.value === actual.value;
}

/** Scores one document. `result` null = the pipeline failed (every field counts as wrong). */
export function scoreDocument(expected: ExpectedDocument, result: PipelineResult | null, error: string | null = null): DocumentScore {
  const fields: FieldScore[] = [];
  let classificationCorrect = true;
  const raised = new Set<string>();
  for (const s of result?.sections ?? []) for (const f of s.flags) if (f.kind === "instruction_text") raised.add(f.kind);

  for (const exp of expected.sections) {
    const got = result?.sections.find((s) => s.docTypeDetected === exp.doc_type) ?? null;
    if (!got || got.pageStart !== exp.page_start || got.pageEnd !== exp.page_end) classificationCorrect = false;
    for (const [field, want] of Object.entries(exp.fields)) {
      const have = got?.fields[field];
      const valueCorrect = got !== null && sameValue(want, have);
      const pageCorrect = valueCorrect && want !== null && want.page !== null ? (have?.page ?? null) === want.page : null;
      fields.push({ file: expected.file, docType: exp.doc_type, field, valueCorrect, pageCorrect });
    }
  }
  if ((result?.sections.length ?? 0) !== expected.sections.length) classificationCorrect = false;
  const wantFlags = new Set<string>(expected.flags.filter((k) => k === "instruction_text"));
  const flagsCorrect = result !== null && [...wantFlags].every((k) => raised.has(k)) && [...raised].every((k) => wantFlags.has(k));
  return { file: expected.file, fields, classificationCorrect: result !== null && classificationCorrect, flagsCorrect, error };
}

export type EvalSummary = {
  documents: number;
  fields: number;
  fieldAccuracy: number;
  pageAccuracy: number;
  classificationAccuracy: number;
  flagAccuracy: number;
  byField: Record<string, { correct: number; total: number }>;
};

const ratio = (a: number, b: number) => (b === 0 ? 1 : Math.round((a / b) * 10_000) / 10_000);

export function summarize(scores: DocumentScore[]): EvalSummary {
  const all = scores.flatMap((s) => s.fields);
  const paged = all.filter((f) => f.pageCorrect !== null);
  const byField: EvalSummary["byField"] = {};
  for (const f of all) {
    const key = f.field;
    byField[key] ??= { correct: 0, total: 0 };
    byField[key].total += 1;
    if (f.valueCorrect) byField[key].correct += 1;
  }
  return {
    documents: scores.length,
    fields: all.length,
    fieldAccuracy: ratio(all.filter((f) => f.valueCorrect).length, all.length),
    pageAccuracy: ratio(paged.filter((f) => f.pageCorrect).length, paged.length),
    classificationAccuracy: ratio(scores.filter((s) => s.classificationCorrect).length, scores.length),
    flagAccuracy: ratio(scores.filter((s) => s.flagsCorrect).length, scores.length),
    byField,
  };
}

export type Baseline = {
  field_accuracy: number | null;
  classification_accuracy: number | null;
  documents: number | null;
  models: { classify: string; extract: string } | null;
  saved_at: string | null;
};

/** Problems that fail the run. Field and classification accuracy may not drop below the baseline. */
export function compareToBaseline(summary: EvalSummary, baseline: Baseline): string[] {
  if (baseline.field_accuracy === null || baseline.classification_accuracy === null) {
    return ["No baseline is saved yet. Run `npm run eval:extract -- --update-baseline` once and commit evals/baseline.json."];
  }
  const problems: string[] = [];
  if (summary.fieldAccuracy < baseline.field_accuracy) {
    problems.push(`Field accuracy ${pct(summary.fieldAccuracy)} is below the baseline ${pct(baseline.field_accuracy)}.`);
  }
  if (summary.classificationAccuracy < baseline.classification_accuracy) {
    problems.push(`Classification accuracy ${pct(summary.classificationAccuracy)} is below the baseline ${pct(baseline.classification_accuracy)}.`);
  }
  return problems;
}

export const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
