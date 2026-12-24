/**
 * Estimated INR cost calculation for Gemini token usage.
 * Default rates reflect Gemini 2.5 Flash standard paid tier (~$0.30/1M input,
 * ~$2.50/1M output at ₹84/USD), configurable via environment variables.
 */

export interface TokenUsage {
  promptTokens: number;
  outputTokens: number;
}

export interface CostBreakdown {
  promptTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  estimatedCostInr: number;
}

const DEFAULT_USD_PER_1M_INPUT = 0.3;
const DEFAULT_USD_PER_1M_OUTPUT = 2.5;
const DEFAULT_USD_TO_INR = 84;

export function estimateGeminiCost(
  usage: TokenUsage,
  opts?: {
    usdPer1MInput?: number;
    usdPer1MOutput?: number;
    usdToInr?: number;
  }
): CostBreakdown {
  const inRate = opts?.usdPer1MInput ?? DEFAULT_USD_PER_1M_INPUT;
  const outRate = opts?.usdPer1MOutput ?? DEFAULT_USD_PER_1M_OUTPUT;
  const fx = opts?.usdToInr ?? DEFAULT_USD_TO_INR;

  const promptTokens = Math.max(0, Math.round(usage.promptTokens));
  const outputTokens = Math.max(0, Math.round(usage.outputTokens));

  const estimatedCostUsd =
    (promptTokens / 1_000_000) * inRate +
    (outputTokens / 1_000_000) * outRate;
  const estimatedCostInr = Number((estimatedCostUsd * fx).toFixed(4));

  return {
    promptTokens,
    outputTokens,
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    estimatedCostInr,
  };
}
