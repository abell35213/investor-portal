import "server-only";

import { toFile } from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { ContentBlockParam, OutputConfig } from "@anthropic-ai/sdk/resources/messages";
import type { PDFDocument } from "pdf-lib";
import type { z } from "zod";

import {
  fieldsFor,
  schemaForDocType,
  type ExtractionDocType,
  type ExtractionFields,
  type ExtractionFlag,
  type SchemaVersion,
  APPRAISAL_SCHEMA_VERSION,
} from "@/lib/extractions/fields";

import type { AiClient } from "./client";
import { CLASSIFY_MAX_TOKENS, EXTRACT_MAX_TOKENS, FILE_EXPIRY_SECONDS, MAX_INLINE_BYTES, type AiModels } from "./config";
import { AiError } from "./errors";
import { chunkRanges, cutPages, loadPdf, type PageRange } from "./pdf";
import { CLASSIFY_INSTRUCTION, CLASSIFY_SYSTEM, EXTRACT_APPRAISAL_SYSTEM, EXTRACT_INSTRUCTION, EXTRACT_SETTLEMENT_SYSTEM } from "./prompts";
import { scrubFields } from "./safety";
import { appraisalOutputV1 } from "./schemas/appraisal.v1";
import { classifySchema } from "./schemas/classify";
import { settlementOutputV1 } from "./schemas/settlement.v1";
import { usageRecord, type AiFeature, type UsageSink } from "./usage";

/**
 * The extraction pipeline for one file, without the database (the job runner in
 * src/lib/server/extraction-jobs.ts loads the file and saves the result).
 *
 *   1. Classify (classify model): forms and page ranges. Files over 100 pages go in 100-page parts.
 *   2. Extract (extract model): each settlement statement or appraisal, sending only its pages,
 *      with the type's versioned schema. A section over 100 pages goes in parts; values the parts
 *      disagree on are flagged as conflicts.
 *   3. Scrub: tax or account numbers removed, instruction-like text flagged.
 *
 * Every call: no tools, a fixed system prompt saying the document is untrusted, a JSON schema,
 * one ai_usage record (even when the answer is refused or invalid). Files up to 23 MB go inline;
 * larger ones go through the Files API and are deleted in `finally`.
 */

export type DocumentInput = { bytes: Uint8Array; mimeType: string };

export type PipelineDeps = {
  client: AiClient;
  models: AiModels;
  recordUsage: UsageSink;
  /** Inline limit; tests lower it to exercise the Files API path. */
  maxInlineBytes?: number;
};

export type ClassifiedSection = { type: ExtractionDocType; pageStart: number; pageEnd: number };

export type ExtractedSection = {
  docTypeDetected: ExtractionDocType;
  pageStart: number;
  pageEnd: number;
  schemaVersion: SchemaVersion;
  modelId: string;
  classifierModelId: string;
  fields: ExtractionFields;
  flags: ExtractionFlag[];
  rentScheduleDetected: boolean;
};

export type PipelineResult = {
  pageCount: number;
  classified: ClassifiedSection[];
  sections: ExtractedSection[];
};

type FileSlice = { bytes: Uint8Array; mimeType: "application/pdf" | "image/jpeg" | "image/png" };

const IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);

async function callStructured<T>(
  deps: PipelineDeps,
  args: {
    feature: AiFeature;
    model: string;
    system: string;
    instruction: string;
    schema: z.ZodType<T>;
    file: FileSlice;
    maxTokens: number;
    effort: NonNullable<OutputConfig["effort"]>;
  },
): Promise<{ output: T; modelId: string }> {
  const format = zodOutputFormat(args.schema);
  let fileId: string | null = null;
  try {
    const isPdf = args.file.mimeType === "application/pdf";
    let block: ContentBlockParam;
    if (args.file.bytes.length <= (deps.maxInlineBytes ?? MAX_INLINE_BYTES)) {
      const data = Buffer.from(args.file.bytes).toString("base64");
      block = isPdf
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
        : { type: "image", source: { type: "base64", media_type: args.file.mimeType as "image/jpeg" | "image/png", data } };
    } else {
      const uploaded = await deps.client.files.upload({
        file: await toFile(args.file.bytes, isPdf ? "document.pdf" : "document-image", { type: args.file.mimeType }),
        expires_in_seconds: FILE_EXPIRY_SECONDS,
      });
      fileId = uploaded.id;
      block = isPdf
        ? { type: "document", source: { type: "file", file_id: fileId } }
        : { type: "image", source: { type: "file", file_id: fileId } };
    }

    const response = await deps.client.messages.create({
      model: args.model,
      max_tokens: args.maxTokens,
      system: [{ type: "text", text: args.system, cache_control: { type: "ephemeral" } }],
      output_config: { format: { type: "json_schema", schema: format.schema }, effort: args.effort },
      messages: [{ role: "user", content: [block, { type: "text", text: args.instruction }] }],
    });
    await deps.recordUsage(usageRecord(args.feature, response.model, response.usage));

    if (response.stop_reason === "refusal") throw new AiError("refusal");
    if (response.stop_reason === "max_tokens") throw new AiError("max_tokens");
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (!text) throw new AiError("no_text_output");
    try {
      return { output: format.parse(text), modelId: response.model };
    } catch {
      // The SDK's parse error quotes the answer; keep only the code.
      throw new AiError("schema_invalid");
    }
  } finally {
    if (fileId) {
      const id = fileId;
      await deps.client.files.delete(id).catch(() => console.error(`ai: Files API delete failed for ${id}`));
    }
  }
}

function sliceOf(doc: DocumentInput): FileSlice["mimeType"] {
  if (doc.mimeType === "application/pdf" || IMAGE_TYPES.has(doc.mimeType)) return doc.mimeType as FileSlice["mimeType"];
  throw new AiError("unsupported_file");
}

/** The bytes of `range`: the original file when it covers every page, otherwise a cut. */
async function bytesFor(doc: DocumentInput, pdf: PDFDocument | null, range: PageRange, total: number): Promise<Uint8Array> {
  if (!pdf || (range.start === 1 && range.end === total)) return doc.bytes;
  return cutPages(pdf, range);
}

function within(page: number, part: PageRange): number | null {
  const length = part.end - part.start + 1;
  return Number.isInteger(page) && page >= 1 && page <= length ? part.start - 1 + page : null;
}

/** Sorted, merged across part boundaries, clamped and without overlaps. */
export function normalizeSections(sections: ClassifiedSection[], total: number): ClassifiedSection[] {
  const sorted = sections
    .map((s) => ({ ...s, pageStart: Math.max(1, s.pageStart), pageEnd: Math.min(total, s.pageEnd) }))
    .filter((s) => s.pageStart <= s.pageEnd)
    .sort((a, b) => a.pageStart - b.pageStart || a.pageEnd - b.pageEnd);
  const out: ClassifiedSection[] = [];
  for (const s of sorted) {
    const prev = out.at(-1);
    if (prev && prev.type === s.type && s.pageStart <= prev.pageEnd + 1) {
      prev.pageEnd = Math.max(prev.pageEnd, s.pageEnd);
      continue;
    }
    const start = prev ? Math.max(s.pageStart, prev.pageEnd + 1) : s.pageStart;
    if (start <= s.pageEnd) out.push({ ...s, pageStart: start });
  }
  return out;
}

/** First non-null value per field across parts; a different non-null value later is a conflict. */
export function mergeParts(parts: ExtractionFields[], keys: readonly string[]): { fields: ExtractionFields; conflicts: string[] } {
  const fields: ExtractionFields = {};
  const conflicts: string[] = [];
  for (const key of keys) {
    let chosen: ExtractionFields[string] = null;
    for (const part of parts) {
      const candidate = part[key] ?? null;
      if (!candidate) continue;
      if (!chosen) chosen = candidate;
      else if (candidate.value !== chosen.value && !conflicts.includes(key)) conflicts.push(key);
    }
    fields[key] = chosen;
  }
  return { fields, conflicts };
}

function offsetFields(raw: Record<string, unknown>, keys: readonly string[], part: PageRange): ExtractionFields {
  const out: ExtractionFields = {};
  for (const key of keys) {
    const f = raw[key] as { value: number | string; page: number } | null | undefined;
    out[key] = f ? { value: f.value, page: within(f.page, part) } : null;
  }
  return out;
}

export async function runPipeline(doc: DocumentInput, deps: PipelineDeps): Promise<PipelineResult> {
  const mimeType = sliceOf(doc);
  const pdf = mimeType === "application/pdf" ? await loadPdf(doc.bytes) : null;
  const total = pdf ? pdf.getPageCount() : 1;
  if (total < 1) throw new AiError("unreadable_pdf");

  // Step 1: classify, in parts of at most 100 pages.
  const raw: ClassifiedSection[] = [];
  const instructionPages = new Set<number>();
  let rentSchedule = false;
  let classifierModelId = deps.models.classify;
  for (const part of chunkRanges(total)) {
    const { output, modelId } = await callStructured(deps, {
      feature: "classify",
      model: deps.models.classify,
      system: CLASSIFY_SYSTEM,
      instruction: CLASSIFY_INSTRUCTION,
      schema: classifySchema,
      file: { bytes: await bytesFor(doc, pdf, part, total), mimeType },
      maxTokens: CLASSIFY_MAX_TOKENS,
      effort: "low",
    });
    classifierModelId = modelId;
    rentSchedule ||= output.rent_schedule_detected;
    if (output.instruction_like_text.found) {
      for (const p of output.instruction_like_text.pages) {
        const page = within(p, part);
        if (page) instructionPages.add(page);
      }
      if (output.instruction_like_text.pages.length === 0) instructionPages.add(part.start);
    }
    for (const s of output.sections) {
      const start = within(s.page_start, part) ?? part.start;
      const end = within(s.page_end, part) ?? part.end;
      raw.push({ type: s.type, pageStart: start, pageEnd: end });
    }
  }
  const classified = normalizeSections(raw, total);

  // Step 2: extract each settlement statement and appraisal from its own pages.
  const sections: ExtractedSection[] = [];
  for (const section of classified) {
    const schemaVersion = schemaForDocType(section.type);
    if (!schemaVersion) continue;
    const defs = fieldsFor(schemaVersion);
    const keys = defs.map((d) => d.key);
    const isAppraisal = schemaVersion === APPRAISAL_SCHEMA_VERSION;
    const parts: ExtractionFields[] = [];
    const sectionInstructionPages = [...instructionPages].filter((p) => p >= section.pageStart && p <= section.pageEnd);
    let rentInSection = false;
    let modelId = deps.models.extract;

    for (const part of chunkRanges(section.pageEnd - section.pageStart + 1).map((r) => ({
      start: section.pageStart - 1 + r.start,
      end: section.pageStart - 1 + r.end,
    }))) {
      const file = { bytes: await bytesFor(doc, pdf, part, total), mimeType };
      const result = isAppraisal
        ? await callStructured(deps, {
            feature: "extract",
            model: deps.models.extract,
            system: EXTRACT_APPRAISAL_SYSTEM,
            instruction: EXTRACT_INSTRUCTION,
            schema: appraisalOutputV1,
            file,
            maxTokens: EXTRACT_MAX_TOKENS,
            effort: "medium",
          })
        : await callStructured(deps, {
            feature: "extract",
            model: deps.models.extract,
            system: EXTRACT_SETTLEMENT_SYSTEM,
            instruction: EXTRACT_INSTRUCTION,
            schema: settlementOutputV1,
            file,
            maxTokens: EXTRACT_MAX_TOKENS,
            effort: "medium",
          });
      modelId = result.modelId;
      const output = result.output as { fields: Record<string, unknown>; instruction_like_text: { found: boolean; pages: number[] }; rent_schedule_present?: boolean };
      parts.push(offsetFields(output.fields, keys, part));
      rentInSection ||= output.rent_schedule_present === true;
      if (output.instruction_like_text.found) {
        for (const p of output.instruction_like_text.pages) {
          const page = within(p, part);
          if (page) sectionInstructionPages.push(page);
        }
        if (output.instruction_like_text.pages.length === 0) sectionInstructionPages.push(part.start);
      }
    }

    const merged = mergeParts(parts, keys);
    const scrubbed = scrubFields(merged.fields, defs);
    const flags: ExtractionFlag[] = [...scrubbed.flags, ...merged.conflicts.map((field) => ({ kind: "conflict" as const, field }))];
    if (sectionInstructionPages.length > 0) {
      flags.push({ kind: "instruction_text", pages: [...new Set(sectionInstructionPages)].sort((a, b) => a - b) });
    }
    sections.push({
      docTypeDetected: section.type,
      pageStart: section.pageStart,
      pageEnd: section.pageEnd,
      schemaVersion,
      modelId,
      classifierModelId,
      fields: scrubbed.fields,
      flags,
      rentScheduleDetected: isAppraisal && (rentInSection || rentSchedule),
    });
  }

  return { pageCount: total, classified, sections };
}
