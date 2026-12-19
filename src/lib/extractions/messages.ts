/** What an admin reads about a failed extraction (src/lib/ai/errors.ts codes). */
export const ERROR_MESSAGE: Partial<Record<string, string>> = {
  encrypted_pdf: "This PDF is password-protected. Upload an unlocked copy.",
  unreadable_pdf: "This PDF couldn't be read. Try exporting it again.",
  unsupported_file: "Only PDF, JPEG and PNG files can be read.",
  file_missing: "The stored file couldn't be found.",
  refusal: "The model declined to read this document. Enter the figures by hand.",
  max_tokens: "The answer was cut off. Run the extraction again.",
  schema_invalid: "The model's answer didn't match the schema. Run the extraction again.",
  max_attempts: "Three attempts failed. Run the extraction again later.",
  model_not_configured: "The AI models aren't configured on the server.",
  api_key_missing: "The AI service key isn't configured on the server.",
  no_extractable_section: "No closing statement or appraisal pages were found.",
};

export function errorMessage(code: string | null): string | null {
  if (!code) return null;
  if (code.startsWith("api_")) return "The AI service didn't answer. It will be tried again.";
  return ERROR_MESSAGE[code] ?? "The extraction failed. Run it again.";
}
