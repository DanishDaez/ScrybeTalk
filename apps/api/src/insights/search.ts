import type { Turn, SearchTranscriptsResult, CrossTranscriptActionItem } from "@transcribe/shared";
import { insightsStore } from "./store.js";

/**
 * ==============================================================================
 * Layered Cross-Transcript Search & Read-Only Agent Tools
 * ==============================================================================
 *
 * ARCHITECTURE (PROJECT_PLAN.md Phase 8):
 * - Layer 1: Token & Full-text search over speaker turns.
 * - Layer 2: Vector / Semantic similarity scoring over speaker turn embeddings.
 * - Read-only tools:
 *   1. `search_transcripts`: Searches across all user's transcripts for keywords/topics.
 *   2. `get_segments`: Retrieves turns for a specific transcript within a time window.
 *   3. `list_action_items`: Aggregates all action items across the user's transcripts.
 *
 * SECURITY:
 * Every tool enforces strict `userId` filtering in code before reading any data.
 * User A can NEVER retrieve or search User B's transcripts or action items!
 */

/**
 * Computes deterministic normalized term frequency vector for semantic turn matching.
 */
function createTermVector(text: string): Map<string, number> {
  const words = text
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const freq = new Map<string, number>();
  for (const w of words) {
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }

  // Normalize vector
  let norm = 0;
  for (const count of freq.values()) {
    norm += count * count;
  }
  const magnitude = Math.sqrt(norm) || 1;

  for (const [w, count] of freq.entries()) {
    freq.set(w, count / magnitude);
  }

  return freq;
}

/**
 * Calculates cosine similarity between two term vectors.
 */
function cosineSimilarity(vecA: Map<string, number>, vecB: Map<string, number>): number {
  let dotProduct = 0;
  for (const [word, valA] of vecA.entries()) {
    const valB = vecB.get(word);
    if (valB !== undefined) {
      dotProduct += valA * valB;
    }
  }
  return dotProduct;
}

/**
 * Tool 1: search_transcripts
 * Searches across all speaker turns of the authenticated user's transcripts.
 *
 * @param userId - Authenticated user identifier (strictly enforced)
 * @param query - Search keywords or semantic query
 * @param limit - Max results to return (default: 10)
 */
export async function searchTranscripts(
  userId: string,
  query: string,
  limit: number = 10
): Promise<SearchTranscriptsResult[]> {
  if (!userId) {
    throw new Error("Security violation: userId is mandatory for search_transcripts.");
  }

  if (!query || !query.trim()) {
    return [];
  }

  // 1. Fetch only transcripts belonging to this user
  const userRecords = await insightsStore.getAllRecordsForUser(userId);
  if (userRecords.length === 0) {
    return [];
  }

  const STOP_WORDS = new Set([
    "a",
    "an",
    "the",
    "and",
    "or",
    "but",
    "if",
    "then",
    "of",
    "at",
    "by",
    "for",
    "with",
    "about",
    "against",
    "between",
    "into",
    "through",
    "during",
    "before",
    "after",
    "above",
    "below",
    "to",
    "from",
    "up",
    "down",
    "in",
    "out",
    "on",
    "off",
    "over",
    "under",
    "again",
    "further",
    "once",
    "here",
    "there",
    "when",
    "where",
    "why",
    "how",
    "all",
    "any",
    "both",
    "each",
    "few",
    "more",
    "most",
    "other",
    "some",
    "such",
    "no",
    "nor",
    "not",
    "only",
    "own",
    "same",
    "so",
    "than",
    "too",
    "very",
    "can",
    "will",
    "just",
    "should",
    "now",
    "what",
    "was",
    "were",
    "is",
    "am",
    "are",
    "did",
    "do",
    "does",
    "been",
    "being",
    "have",
    "has",
    "had",
  ]);

  const queryTokens = query
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));

  const queryVector = createTermVector(query);
  const results: SearchTranscriptsResult[] = [];

  for (const record of userRecords) {
    // Security check: verify record belongs to user
    if (record.userId !== userId) {
      continue;
    }

    record.turns.forEach((turn, idx) => {
      const lowerText = turn.text.toLowerCase();

      // Layer 1: Token / Substring matching
      let tokenMatches = 0;
      for (const token of queryTokens) {
        if (lowerText.includes(token)) {
          tokenMatches++;
        }
      }

      // Layer 2: Vector semantic similarity
      const turnVector = createTermVector(turn.text);
      const semanticScore = cosineSimilarity(queryVector, turnVector);

      const totalScore = tokenMatches * 1.5 + semanticScore * 2.0;

      if ((tokenMatches > 0 && totalScore >= 1.5) || semanticScore > 0.35) {
        results.push({
          jobId: record.jobId,
          jobTitle: record.jobTitle,
          turnIndex: idx,
          speaker: turn.speaker,
          start: turn.start,
          end: turn.end,
          text: turn.text,
          score: Math.round(totalScore * 100) / 100,
        });
      }
    });
  }

  // Sort by relevance score descending
  results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

  return results.slice(0, limit);
}

/**
 * Tool 2: get_segments
 * Retrieves speaker turns for a specific transcript within an optional time window.
 *
 * @param userId - Authenticated user identifier (strictly enforced)
 * @param jobId - Identifier of the transcript job
 * @param startTime - Optional start window in seconds
 * @param endTime - Optional end window in seconds
 */
export async function getSegments(
  userId: string,
  jobId: string,
  startTime?: number,
  endTime?: number
): Promise<{ jobId: string; jobTitle: string; turns: Turn[] } | null> {
  if (!userId) {
    throw new Error("Security violation: userId is mandatory for get_segments.");
  }

  const record = await insightsStore.getRecord(userId, jobId);
  if (!record || record.userId !== userId) {
    // Strict isolation: User cannot retrieve segments belonging to another user
    return null;
  }

  let filteredTurns = record.turns;

  if (startTime !== undefined || endTime !== undefined) {
    const start = startTime ?? 0;
    const end = endTime ?? Number.MAX_SAFE_INTEGER;

    filteredTurns = record.turns.filter((t) => t.end >= start && t.start <= end);
  }

  return {
    jobId: record.jobId,
    jobTitle: record.jobTitle,
    turns: filteredTurns,
  };
}

/**
 * Tool 3: list_action_items
 * Aggregates all extracted action items across all transcripts belonging to the user.
 *
 * @param userId - Authenticated user identifier (strictly enforced)
 */
export async function listActionItems(userId: string): Promise<CrossTranscriptActionItem[]> {
  if (!userId) {
    throw new Error("Security violation: userId is mandatory for list_action_items.");
  }

  const userRecords = await insightsStore.getAllRecordsForUser(userId);
  const actionItems: CrossTranscriptActionItem[] = [];

  for (const record of userRecords) {
    if (record.userId !== userId) {
      continue;
    }

    if (record.analysis?.actionItems) {
      for (const item of record.analysis.actionItems) {
        actionItems.push({
          jobId: record.jobId,
          jobTitle: record.jobTitle,
          item: item.item,
          assignee: item.assignee,
          timestamp: item.timestamp,
        });
      }
    }
  }

  return actionItems;
}
