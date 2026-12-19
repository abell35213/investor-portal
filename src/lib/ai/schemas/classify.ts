import "server-only";

import { z } from "zod";

import { EXTRACTION_DOC_TYPES } from "@/lib/extractions/fields";

import { instructionReport } from "./field";

/** Step 1: what forms the file holds, and where. Pages refer to the attached file. */
export const classifySchema = z.object({
  sections: z
    .array(
      z.object({
        type: z.enum(EXTRACTION_DOC_TYPES).describe(
          "alta_settlement: ALTA settlement statement; hud1: HUD-1; closing_disclosure: Closing Disclosure (CFPB); " +
            "appraisal_1004_1007: legacy Fannie Mae 1004 URAR, with or without a 1007 rent schedule; " +
            "urar_uad36: redesigned URAR (UAD 3.6); owner_statement: property manager owner statement; other: anything else",
        ),
        page_start: z.number().int().min(1),
        page_end: z.number().int().min(1),
      }),
    )
    .describe("Contiguous page ranges, one per form, in page order. Cover every page."),
  rent_schedule_detected: z
    .boolean()
    .describe("True if the file includes a rent schedule (Form 1007 or the URAR rental section with market rent)"),
  instruction_like_text: instructionReport,
});
export type ClassifyOutput = z.infer<typeof classifySchema>;
