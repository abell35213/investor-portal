import "server-only";

import { z } from "zod";

import { APPRAISAL_FIELDS, APPRAISAL_SCHEMA_VERSION } from "@/lib/extractions/fields";

import { fieldSchema, instructionReport } from "./field";

/** Versioned: a change to the fields needs appraisal.v2 and a matching migration. */
export const APPRAISAL_VERSION = APPRAISAL_SCHEMA_VERSION;

const D: Record<string, string> = {
  appraised_value: "Final opinion of market value (as-is unless only a subject-to value is given).",
  effective_date: "Effective date of the appraisal.",
  report_date: "Date the report was signed.",
  appraiser_name: "Appraiser's name as signed. A name only, never a license number.",
  market_rent: "Monthly market rent from the rent schedule (Form 1007 or the URAR rental section).",
  comparable_count: "Number of comparable sales in the sales comparison grid.",
};

export const appraisalFieldsV1 = z.object(
  Object.fromEntries(APPRAISAL_FIELDS.map((def) => [def.key, fieldSchema(def, D[def.key])])),
);

export const appraisalOutputV1 = z.object({
  fields: appraisalFieldsV1,
  rent_schedule_present: z.boolean().describe("True if these pages include a rent schedule with market rent"),
  instruction_like_text: instructionReport,
});
export type AppraisalOutputV1 = z.infer<typeof appraisalOutputV1>;
