import { APIConnectionError, AnthropicError, InternalServerError, RateLimitError } from "@anthropic-ai/sdk";
import { EncryptedPDFError } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { aiModels } from "@/lib/ai/config";
import { AiError, errorCode, isRetryable } from "@/lib/ai/errors";
import { errorMessage } from "@/lib/extractions/messages";

describe("AI error codes", () => {
  it("maps errors to codes, never messages", () => {
    expect(errorCode(new AiError("refusal"))).toBe("refusal");
    expect(errorCode(new RateLimitError(429, {}, "rate limited: some response text", new Headers()))).toBe("api_429");
    expect(errorCode(new InternalServerError(500, {}, "boom", new Headers()))).toBe("api_500");
    expect(errorCode(new APIConnectionError({ message: "socket hang up" }))).toBe("api_connection");
    expect(errorCode(new AnthropicError("Failed to parse structured output: {\"lender\": ...}"))).toBe("schema_invalid");
    expect(errorCode(new EncryptedPDFError())).toBe("encrypted_pdf");
    expect(errorCode(new Error("anything"))).toBe("internal_error");
  });

  it("an AiError's message is its code", () => {
    expect(new AiError("schema_invalid").message).toBe("schema_invalid");
  });

  it("retries rate limits, overload, server and network errors only", () => {
    for (const code of ["api_429", "api_500", "api_529", "api_connection", "api_timeout"] as const) expect(isRetryable(code), code).toBe(true);
    for (const code of ["api_400", "api_401", "refusal", "encrypted_pdf", "schema_invalid"] as const) expect(isRetryable(code), code).toBe(false);
  });

  it("explains codes to admins", () => {
    expect(errorMessage("encrypted_pdf")).toBe("This PDF is password-protected. Upload an unlocked copy.");
    expect(errorMessage("api_529")).toMatch(/tried again/);
    expect(errorMessage(null)).toBeNull();
  });
});

describe("model configuration", () => {
  it("reads both models from the environment", () => {
    expect(aiModels({ CLAUDE_MODEL_HAIKU: "h", CLAUDE_MODEL_SONNET: "s" })).toEqual({ classify: "h", extract: "s" });
  });

  it("fails without them", () => {
    expect(() => aiModels({ CLAUDE_MODEL_HAIKU: "h" })).toThrow("model_not_configured");
  });
});
