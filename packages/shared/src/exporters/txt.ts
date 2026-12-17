import type { Turn } from "../types";

/**
 * Formats seconds into MM:SS or HH:MM:SS format
 */
function formatSimpleTime(seconds: number): string {
  const safeSec = Math.max(0, seconds);
  const hrs = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = Math.floor(safeSec % 60);

  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");

  if (hrs > 0) {
    const hh = String(hrs).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/**
 * Converts speaker turns into a formatted plain text (.txt) document.
 */
export function exportToTxt(turns: Turn[], speakerMap: Record<number, string> = {}): string {
  if (!turns || turns.length === 0) {
    return "";
  }

  return turns
    .map((turn) => {
      const speakerLabel = speakerMap[turn.speaker] ?? `Speaker ${turn.speaker + 1}`;
      const timeStr = formatSimpleTime(turn.start);
      return `[${timeStr}] ${speakerLabel}:\n${turn.text}`;
    })
    .join("\n\n")
    .concat("\n");
}
