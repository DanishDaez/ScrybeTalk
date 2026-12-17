import type { Word, SpeakerSegment, Turn } from "@transcribe/shared";

/**
 * Raw word shape returned by the ASR model hypothesis.
 * Start/end can be in seconds or frame offsets (0.08s per frame).
 */
export interface RawAsrWord {
  word: string;
  start?: number;
  end?: number;
  start_offset?: number;
  end_offset?: number;
}

/**
 * A word annotated with its assigned speaker number (0-based).
 */
export interface AnnotatedWord extends Word {
  speaker: number;
}

/**
 * Helper to test if a word ends with terminal punctuation (. ? !).
 * Also matches punctuation followed by quotes or closing brackets.
 */
function isEnd(word: AnnotatedWord): boolean {
  if (!word || !word.word) return false;
  const text = word.word.trim();
  return (
    text.endsWith(".") || text.endsWith("?") || text.endsWith("!") || /[.?!]["')\]]?$/.test(text)
  );
}

/**
 * 1. Clean words:
 * Strip <...> language tags, drop empty tokens, and convert frame offsets
 * to seconds (offset * 0.08) if timestamps are not in seconds.
 */
export function cleanWords(rawWords: RawAsrWord[]): Word[] {
  if (!rawWords || !Array.isArray(rawWords)) return [];

  const words: Word[] = [];
  for (const w of rawWords) {
    if (!w || typeof w.word !== "string") continue;

    // Strip language tags like <en-US> and whitespace
    const text = w.word.replace(/<[^>]+>/g, "").trim();
    if (!text) continue;

    // FastConformer ASR returns either seconds or 80ms frame offsets
    const start = w.start !== undefined ? w.start : (w.start_offset ?? 0) * 0.08;
    const end = w.end !== undefined ? w.end : (w.end_offset ?? 0) * 0.08;

    words.push({ word: text, start, end });
  }
  return words;
}

/**
 * 2. Assign speaker:
 * Finds the speaker for a word using its midpoint (start + end) / 2.
 * If the midpoint falls within a diarization segment, returns that segment's speaker.
 * If it falls into a gap between segments, returns the speaker of the nearest segment.
 */
export function assignSpeaker(word: Word, segments: SpeakerSegment[]): number {
  if (!segments || segments.length === 0) return 0;

  const start = word?.start ?? 0;
  const end = word?.end ?? start;
  const mid = (start + end) / 2;

  // 1. Check if word midpoint is contained directly within a segment
  for (const seg of segments) {
    if (seg.start <= mid && mid <= seg.end) {
      return seg.speaker;
    }
  }

  // 2. Midpoint falls in a silence/transition gap: find nearest segment boundary
  let bestDistance = Infinity;
  let bestSpeaker = segments[0].speaker;

  for (const seg of segments) {
    const distance = Math.min(Math.abs(mid - seg.start), Math.abs(mid - seg.end));
    if (distance < bestDistance) {
      bestDistance = distance;
      bestSpeaker = seg.speaker;
    }
  }

  return bestSpeaker;
}

/**
 * 3. Snap boundaries:
 * Fixes mid-sentence speaker boundary errors. If a speaker change occurs
 * without sentence punctuation (. ? !), and one side has <= maxStray words,
 * reassign those stray words to the dominant speaker.
 */
export function snapBoundaries(words: AnnotatedWord[], maxStray: number = 3): AnnotatedWord[] {
  if (!words || words.length <= 1) return (words || []).map((w) => ({ ...w }));

  // Create shallow copies of word annotations to avoid mutating input parameters
  const result: AnnotatedWord[] = words.map((w) => ({ ...w }));

  for (let i = 1; i < result.length; i++) {
    // If a speaker switch occurred without preceding punctuation (. ? !)
    if (result[i].speaker !== result[i - 1].speaker && !isEnd(result[i - 1])) {
      // Find end of current sentence clause (scan forward)
      let j = i;
      while (j < result.length - 1 && !isEnd(result[j])) {
        j++;
      }

      // Find start of current sentence clause (scan backward)
      let k = i - 1;
      while (k > 0 && !isEnd(result[k - 1])) {
        k--;
      }

      const tail = j - i + 1;
      const head = i - k;

      // Reassign the smaller side to dominant speaker if <= maxStray
      if (tail <= head && tail <= maxStray) {
        for (let x = i; x <= j; x++) {
          result[x].speaker = result[i - 1].speaker;
        }
      } else if (head < tail && head <= maxStray) {
        for (let x = k; x < i; x++) {
          result[x].speaker = result[i].speaker;
        }
      }
    }
  }

  return result;
}

/**
 * 4. Turns from words:
 * Groups contiguous words spoken by the same speaker into Turn objects
 * { speaker, start, end, text }.
 */
export function turnsFromWords(words: AnnotatedWord[]): Turn[] {
  if (!words || words.length === 0) return [];

  const turns: Turn[] = [];

  for (const w of words) {
    if (turns.length > 0 && turns[turns.length - 1].speaker === w.speaker) {
      const currentTurn = turns[turns.length - 1];
      currentTurn.text += " " + w.word;
      currentTurn.end = w.end;
    } else {
      turns.push({
        speaker: w.speaker,
        start: w.start,
        end: w.end,
        text: w.word,
      });
    }
  }

  return turns;
}

/**
 * Complete merge pipeline:
 * Runs cleanWords -> assignSpeaker -> snapBoundaries -> turnsFromWords.
 */
export function mergeWordsAndSpeakers(rawWords: RawAsrWord[], segments: SpeakerSegment[]): Turn[] {
  if (!rawWords || rawWords.length === 0) return [];
  const cleaned = cleanWords(rawWords);
  if (cleaned.length === 0) return [];
  const safeSegments = segments || [];
  const annotated: AnnotatedWord[] = cleaned.map((w) => ({
    ...w,
    speaker: assignSpeaker(w, safeSegments),
  }));
  const snapped = snapBoundaries(annotated);
  return turnsFromWords(snapped);
}
