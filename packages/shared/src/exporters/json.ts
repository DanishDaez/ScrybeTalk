import type { Turn, Transcript } from "../types";

/**
 * Converts transcript or speaker turns into formatted JSON string.
 */
export function exportToJson(data: Transcript | { turns: Turn[]; [key: string]: unknown }): string {
  return JSON.stringify(data, null, 2);
}
