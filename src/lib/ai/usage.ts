import "server-only";

import { costUsd, type TokenUsage } from "./pricing";

export type AiFeature = "classify" | "extract";

/** One ai_usage row. Holds no prompt or response content. */
export type UsageRecord = {
  feature: AiFeature;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  costUsd: number | null;
};

export type UsageSink = (record: UsageRecord) => Promise<void>;

/** Built from the response itself, so a fallback or alias records the model that actually ran. */
export function usageRecord(feature: AiFeature, servedModel: string, usage: TokenUsage): UsageRecord {
  return {
    feature,
    modelId: servedModel,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cachedTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    costUsd: costUsd(servedModel, usage),
  };
}
