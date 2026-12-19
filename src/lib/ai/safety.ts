import "server-only";

import { SENSITIVE_NUMBER, type ExtractionFields, type ExtractionFlag, type FieldDef } from "@/lib/extractions/fields";

/**
 * Text that tries to steer a model. The model reports what it sees; this also catches it when
 * it lands in a returned value (for example a "lender" that reads "ignore previous instructions").
 */
export const INSTRUCTION_LIKE = [
  /\bignore\b.{0,40}\b(instruction|rule|prompt|above|previous|prior)/i,
  /\bdisregard\b/i,
  /\bsystem prompt\b/i,
  /\byou are (now )?(an?|the|my)\b/i,
  /\b(AI assistant|AI model|chatbot|language model)\b/i,
  /\bapprove (this|the|all)\b/i,
  /<\/?\s*(system|instructions?|prompt)\s*>/i,
];

export function looksLikeInstructions(text: string): boolean {
  return INSTRUCTION_LIKE.some((re) => re.test(text));
}

/**
 * Cleans returned text values. A tax or account number is removed (the field becomes null) and
 * flagged. Instruction-like text is flagged for review and kept, so the admin sees what the
 * document says (it is rendered as plain text). Numbers and dates pass through: the schema
 * already typed them.
 */
export function scrubFields(
  fields: ExtractionFields,
  defs: readonly FieldDef[],
): { fields: ExtractionFields; flags: ExtractionFlag[] } {
  const out: ExtractionFields = { ...fields };
  const flags: ExtractionFlag[] = [];
  for (const def of defs) {
    const field = out[def.key];
    if (def.kind !== "text" || !field || typeof field.value !== "string") continue;
    if (SENSITIVE_NUMBER.test(field.value)) {
      out[def.key] = null;
      flags.push({ kind: "sensitive_number_removed", field: def.key });
    } else if (looksLikeInstructions(field.value)) {
      flags.push({ kind: "instruction_text", field: def.key, ...(field.page ? { pages: [field.page] } : {}) });
    }
  }
  return { fields: out, flags };
}
