import "server-only";

import { AiError } from "./errors";

/**
 * AI settings. Model IDs come from the environment only (CLAUDE.md: never hard-code them) and
 * are saved on every result. Changing one needs `npm run eval:extract` to show no drop.
 */
export type AiModels = {
  /** Step 1, classify: document type and page ranges. */
  classify: string;
  /** Step 2, extract: the type's versioned schema. */
  extract: string;
};

export function aiModels(env: Record<string, string | undefined> = process.env): AiModels {
  const classify = env.CLAUDE_MODEL_HAIKU?.trim();
  const extract = env.CLAUDE_MODEL_SONNET?.trim();
  if (!classify || !extract) throw new AiError("model_not_configured");
  return { classify, extract };
}

/** Standard requests take up to 100 pages of PDF (docs/SPEC.md); longer files are split. */
export const MAX_PDF_PAGES_PER_REQUEST = 100;

/**
 * Requests are capped at 32 MB and base64 grows bytes by 4/3, so files up to 23 MB go inline;
 * anything larger goes through the Files API and is deleted right after use.
 */
export const MAX_INLINE_BYTES = 23 * 1024 * 1024;

/** Files API uploads also expire on their own after an hour, in case a delete fails. */
export const FILE_EXPIRY_SECONDS = 3600;

export const CLASSIFY_MAX_TOKENS = 4096;
export const EXTRACT_MAX_TOKENS = 16000;
