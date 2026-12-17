/**
 * ==============================================================================
 * Supported Languages Configuration
 * ==============================================================================
 *
 * WHY RESTRICT TARGET LANGUAGES?
 * ------------------------------
 * As specified in PROJECT_PLAN.md Section 6 (Phase 6):
 * "Restrict offered target languages to a configured list; show which source
 * languages the chosen transcription model supports."
 *
 * This ensures high translation quality, consistent UI presentation, and
 * prevents hallucination or formatting errors when calling LLM translation models.
 */

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

/**
 * Curated list of offered target languages for LLM translation.
 */
export const SUPPORTED_TARGET_LANGUAGES: LanguageOption[] = [
  { code: "es", name: "Spanish", nativeName: "Español" },
  { code: "fr", name: "French", nativeName: "Français" },
  { code: "de", name: "German", nativeName: "Deutsch" },
  { code: "ja", name: "Japanese", nativeName: "日本語" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
  { code: "zh", name: "Chinese (Simplified)", nativeName: "简体中文" },
  { code: "it", name: "Italian", nativeName: "Italiano" },
  { code: "pt", name: "Portuguese", nativeName: "Português" },
];

/**
 * List of primary spoken languages supported by the Nemotron ASR model.
 */
export const NEMOTRON_SOURCE_LANGUAGES: LanguageOption[] = [
  { code: "auto", name: "Auto-detect", nativeName: "Auto" },
  { code: "en-US", name: "English (US)", nativeName: "English" },
  { code: "es-ES", name: "Spanish", nativeName: "Español" },
  { code: "fr-FR", name: "French", nativeName: "Français" },
  { code: "de-DE", name: "German", nativeName: "Deutsch" },
  { code: "ja-JP", name: "Japanese", nativeName: "日本語" },
  { code: "hi-IN", name: "Hindi", nativeName: "हिन्दी" },
  { code: "it-IT", name: "Italian", nativeName: "Italiano" },
  { code: "pt-BR", name: "Portuguese (Brazil)", nativeName: "Português" },
  { code: "ru-RU", name: "Russian", nativeName: "Русский" },
  { code: "zh-CN", name: "Chinese (Mandarin)", nativeName: "中文" },
];

/**
 * Check if a given language code is supported as a translation target.
 */
export function isSupportedTargetLanguage(code: string): boolean {
  return SUPPORTED_TARGET_LANGUAGES.some((lang) => lang.code.toLowerCase() === code.toLowerCase());
}
