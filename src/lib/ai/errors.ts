import "server-only";

import { APIConnectionError, APIError, AnthropicError, CredentialsError } from "@anthropic-ai/sdk";
import { EncryptedPDFError } from "pdf-lib";

/**
 * Extraction failures are recorded and logged as codes only: never prompt text, response text,
 * field values or an SDK error message (which can quote the response).
 */
export const AI_ERROR_CODES = [
  "model_not_configured",
  "api_key_missing",
  "encrypted_pdf",
  "unreadable_pdf",
  "unsupported_file",
  "file_missing",
  "refusal",
  "max_tokens",
  "schema_invalid",
  "no_text_output",
  "api_connection",
  "api_timeout",
  "internal_error",
] as const;
export type AiErrorCode = (typeof AI_ERROR_CODES)[number] | `api_${number}`;

export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    // The message is the code, so nothing else can leak through it.
    super(code);
    this.name = "AiError";
  }
}

/**
 * pdf-lib's EncryptedPDFError is an ES5-style subclass, so `instanceof` can miss it; its fixed
 * message (no document content) is checked too.
 */
export function isEncryptedPdfError(error: unknown): boolean {
  return error instanceof EncryptedPDFError || (error instanceof Error && /^Input document to `PDFDocument\.load` is encrypted/.test(error.message));
}

export function errorCode(error: unknown): AiErrorCode {
  if (error instanceof AiError) return error.code;
  if (isEncryptedPdfError(error)) return "encrypted_pdf";
  if (error instanceof APIConnectionError) {
    return error.constructor.name === "APIConnectionTimeoutError" ? "api_timeout" : "api_connection";
  }
  if (error instanceof APIError && typeof error.status === "number") return `api_${error.status}`;
  if (error instanceof CredentialsError) return "api_key_missing";
  if (error instanceof AnthropicError) return "schema_invalid";
  return "internal_error";
}

/** Worth another attempt: rate limits, overload, server errors and network trouble. */
export function isRetryable(code: AiErrorCode): boolean {
  if (code === "api_connection" || code === "api_timeout") return true;
  const m = /^api_(\d{3})$/.exec(code);
  if (!m) return false;
  const status = Number(m[1]);
  return status === 408 || status === 409 || status === 429 || status >= 500;
}
