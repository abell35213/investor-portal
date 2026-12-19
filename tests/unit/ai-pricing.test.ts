import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { costUsd } from "@/lib/ai/pricing";
import { usageRecord } from "@/lib/ai/usage";

describe("AI cost", () => {
  it("prices Sonnet 5.5 at $2 in / $10 out per million tokens", () => {
    // 10,000 x $2 + 1,000 x $10 = $0.02 + $0.01
    expect(costUsd("claude-sonnet-5-5", { input_tokens: 10_000, output_tokens: 1_000 })).toBe(0.03);
  });

  it("adds cache reads and writes", () => {
    // 100,000 cache reads x $0.10 + 4,000 writes x $2.50 = $0.01 + $0.01
    expect(costUsd("claude-sonnet-5-5", { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 4_000 })).toBe(0.02);
  });

  it("prices Haiku 5.5 at $0.10 / $0.50, and the long-context rate above 100K prompt tokens", () => {
    // 5,000 x $0.10 + 300 x $0.50 = $0.0005 + $0.00015
    expect(costUsd("claude-haiku-5-5", { input_tokens: 5_000, output_tokens: 300 })).toBe(0.00065);
    // 200,000 x $0.50 + 1,000 x $2.50 = $0.10 + $0.0025
    expect(costUsd("claude-haiku-5-5", { input_tokens: 200_000, output_tokens: 1_000 })).toBe(0.1025);
  });

  it("returns null for a model without a price", () => {
    expect(costUsd("some-new-model", { input_tokens: 1, output_tokens: 1 })).toBeNull();
  });

  it("records the model that answered, with tokens and cost", () => {
    expect(usageRecord("extract", "claude-sonnet-5-5", { input_tokens: 10_000, output_tokens: 1_000, cache_read_input_tokens: null })).toEqual({
      feature: "extract",
      modelId: "claude-sonnet-5-5",
      inputTokens: 10_000,
      outputTokens: 1_000,
      cachedTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0.03,
    });
  });
});
