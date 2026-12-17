import type { Turn } from "../types";

/**
 * Formats seconds into SRT timestamp format: HH:MM:SS,mmm
 */
export function formatSrtTimestamp(seconds: number): string {
  const safeSec = Math.max(0, seconds);
  const totalMs = Math.round(safeSec * 1000);

  const ms = totalMs % 1000;
  const totalSecs = Math.floor(totalMs / 1000);
  const secs = totalSecs % 60;
  const mins = Math.floor((totalSecs % 3600) / 60);
  const hrs = Math.floor(totalSecs / 3600);

  const hh = String(hrs).padStart(2, "0");
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  const mmm = String(ms).padStart(3, "0");

  return `${hh}:${mm}:${ss},${mmm}`;
}

/**
 * Converts speaker turns into SubRip Subtitle (.srt) format.
 *
 * @param turns - Array of speaker turns.
 * @param speakerMap - Optional map of speaker indices to custom names (e.g. { 0: "Host" }).
 */
export function exportToSrt(turns: Turn[], speakerMap: Record<number, string> = {}): string {
  if (!turns || turns.length === 0) {
    return "";
  }

  return turns
    .map((turn, index) => {
      const speakerLabel = speakerMap[turn.speaker] ?? `Speaker ${turn.speaker + 1}`;
      const startTime = formatSrtTimestamp(turn.start);
      const endTime = formatSrtTimestamp(turn.end);

      return `${index + 1}\n${startTime} --> ${endTime}\n[${speakerLabel}] ${turn.text}`;
    })
    .join("\n\n")
    .concat("\n");
}
