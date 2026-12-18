import { ProviderAdapter } from "./types";
import { openAIAdapter } from "./openai";
import { anthropicAdapter } from "./anthropic";

const ADAPTERS: Record<string, ProviderAdapter> = {
  openai: openAIAdapter,
  anthropic: anthropicAdapter,
};

export const SUPPORTED_PROVIDERS = Object.keys(ADAPTERS);

export function getProviderAdapter(provider: string): ProviderAdapter | undefined {
  return ADAPTERS[provider.toLowerCase()];
}

/**
 * Resolves the target provider and normalized model name from a requested model string.
 * Supports explicit `provider/model` prefixes (e.g. `anthropic/claude-3-5-sonnet-20241022`)
 * as well as automatic detection by model name prefix.
 */
export function resolveProviderAndModel(rawModel: string): {
  provider: string;
  model: string;
} {
  const trimmed = rawModel.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx > 0) {
    const prefix = trimmed.slice(0, slashIdx).toLowerCase();
    const rest = trimmed.slice(slashIdx + 1);
    if (ADAPTERS[prefix]) {
      return { provider: prefix, model: rest };
    }
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("claude")) {
    return { provider: "anthropic", model: trimmed };
  }

  // Default to OpenAI (handles gpt-*, o1*, o3*, o4*, chatgpt-*, etc.)
  return { provider: "openai", model: trimmed };
}
