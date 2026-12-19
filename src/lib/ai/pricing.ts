import "server-only";

/**
 * Prices in US dollars per million tokens, keyed by model ID (first-party API rates).
 * A model missing here is logged with cost null; add it before switching models.
 */
type Rates = { input: number; output: number; cacheRead: number; cacheWrite: number; longContext?: { above: number; input: number; output: number } };

export const PRICES: Record<string, Rates> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    // Prompts over 100K tokens are billed at the higher rate.
    longContext: { above: 100_000, input: 0.5, output: 2.5 },
  },
};

export type TokenUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

/** Dollars, rounded to 6 decimals; null when the model has no price. */
export function costUsd(model: string, usage: TokenUsage): number | null {
  const rates = PRICES[model];
  if (!rates) return null;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const promptTokens = usage.input_tokens + cacheRead + cacheWrite;
  const long = rates.longContext && promptTokens > rates.longContext.above ? rates.longContext : null;
  const input = long?.input ?? rates.input;
  const output = long?.output ?? rates.output;
  const scale = input / rates.input;
  const dollars =
    (usage.input_tokens * input +
      usage.output_tokens * output +
      cacheRead * rates.cacheRead * scale +
      cacheWrite * rates.cacheWrite * scale) /
    1_000_000;
  return Math.round(dollars * 1_000_000) / 1_000_000;
}
