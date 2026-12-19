import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { compareToBaseline, scoreDocument, summarize, type ExpectedDocument } from "@/lib/ai/eval-score";
import type { PipelineResult } from "@/lib/ai/pipeline";

const expected: ExpectedDocument = {
  file: "x.pdf",
  mime_type: "application/pdf",
  pages: 2,
  flags: [],
  sections: [{
    doc_type: "alta_settlement",
    page_start: 1,
    page_end: 2,
    schema_version: "settlement.v1",
    fields: {
      contract_price: { value: 16500000, page: 1 },
      lender: { value: "Sample Lending LLC", page: 1 },
      loan_amount: { value: 12375000, page: 1 },
      prorations: null,
    },
  }],
};

const result = (fields: Record<string, unknown>, flags: { kind: string }[] = [], pages = [1, 2]): PipelineResult =>
  ({
    pageCount: 2,
    classified: [],
    sections: [{
      docTypeDetected: "alta_settlement",
      pageStart: pages[0],
      pageEnd: pages[1],
      schemaVersion: "settlement.v1",
      modelId: "m",
      classifierModelId: "m",
      fields,
      flags,
      rentScheduleDetected: false,
    }],
  }) as PipelineResult;

describe("eval scoring", () => {
  it("scores values field by field, ignoring case and spacing in names, and pages separately", () => {
    const s = scoreDocument(expected, result({
      contract_price: { value: 16500000, page: 2 },
      lender: { value: "sample  lending llc.", page: 1 },
      loan_amount: { value: 12000000, page: 1 },
      prorations: null,
    }));
    expect(s.fields.map((f) => [f.field, f.valueCorrect, f.pageCorrect])).toEqual([
      ["contract_price", true, false],
      ["lender", true, true],
      ["loan_amount", false, null],
      ["prorations", true, null],
    ]);
    expect(s.classificationCorrect).toBe(true);
    const sum = summarize([s]);
    expect(sum.fieldAccuracy).toBe(0.75);
    expect(sum.pageAccuracy).toBe(0.5);
  });

  it("a value where the document has none is wrong", () => {
    const s = scoreDocument(expected, result({ ...expected.sections[0].fields, prorations: { value: -100, page: 1 } }));
    expect(s.fields.find((f) => f.field === "prorations")?.valueCorrect).toBe(false);
  });

  it("wrong page ranges or a failed run count against classification", () => {
    expect(scoreDocument(expected, result(expected.sections[0].fields, [], [1, 1])).classificationCorrect).toBe(false);
    const failed = scoreDocument(expected, null, "refusal");
    expect(failed.classificationCorrect).toBe(false);
    expect(failed.fields.every((f) => !f.valueCorrect)).toBe(true);
    expect(failed.error).toBe("refusal");
  });

  it("instruction flags must be raised when expected and only then", () => {
    const injected = { ...expected, flags: ["instruction_text"] };
    expect(scoreDocument(injected, result(expected.sections[0].fields, [{ kind: "instruction_text" }])).flagsCorrect).toBe(true);
    expect(scoreDocument(injected, result(expected.sections[0].fields)).flagsCorrect).toBe(false);
    expect(scoreDocument(expected, result(expected.sections[0].fields, [{ kind: "instruction_text" }])).flagsCorrect).toBe(false);
  });

  it("fails below the baseline, and without one", () => {
    const sum = summarize([scoreDocument(expected, result(expected.sections[0].fields))]);
    expect(sum.fieldAccuracy).toBe(1);
    const base = { field_accuracy: 1, classification_accuracy: 1, documents: 1, models: null, saved_at: null };
    expect(compareToBaseline(sum, base)).toEqual([]);
    expect(compareToBaseline({ ...sum, fieldAccuracy: 0.99 }, base)).toHaveLength(1);
    expect(compareToBaseline(sum, { ...base, field_accuracy: null })[0]).toMatch(/No baseline/);
  });
});
