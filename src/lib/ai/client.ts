import "server-only";

import Anthropic from "@anthropic-ai/sdk";

/**
 * The slice of the SDK the pipeline uses, so tests can pass a fake. Extraction calls get no
 * tools (CLAUDE.md): the pipeline never sends a `tools` field.
 */
export type AiClient = {
  messages: Pick<Anthropic["messages"], "create">;
  files: Pick<Anthropic["files"], "upload" | "delete">;
};

/** Server-only client. Reads ANTHROPIC_API_KEY; SDK logging is off so nothing echoes responses. */
export function createAiClient(): AiClient {
  return new Anthropic({ maxRetries: 2, timeout: 5 * 60 * 1000, logLevel: "off" });
}
