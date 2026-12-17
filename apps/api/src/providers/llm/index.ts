import type { AppConfig } from "../../config";
import type { LLMProvider } from "./types";
import { FixtureLLMProvider } from "./fixture";
import { GeminiLLMProvider } from "./gemini";

export type { LLMProvider, TranslateOptions, TranslatedItem, AnalyzeOptions } from "./types";
export {
  TranslationValidationError,
  validateTranslatedTurnsJson,
  AnalysisValidationError,
  validateTranscriptAnalysisJson,
} from "./types";
export { FixtureLLMProvider } from "./fixture";
export { GeminiLLMProvider } from "./gemini";

/**
 * Resolves the active LLM Provider based on application configuration.
 *
 * Defaults to FixtureLLMProvider if no GEMINI_API_KEY is configured,
 * ensuring local offline tests and development work out-of-the-box.
 */
export function getLLMProvider(config: AppConfig): LLMProvider {
  if (config.geminiApiKey && process.env.NODE_ENV !== "test") {
    return new GeminiLLMProvider({ apiKey: config.geminiApiKey });
  }

  return new FixtureLLMProvider();
}
