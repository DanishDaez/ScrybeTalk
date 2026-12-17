export interface WerResult {
  /** Word error rate as a decimal (e.g. 0.15 for 15% error rate) */
  wer: number;
  /** Number of substituted words */
  substitutions: number;
  /** Number of deleted words */
  deletions: number;
  /** Number of inserted words */
  insertions: number;
  /** Total number of words in the reference text */
  referenceWordCount: number;
}

/**
 * Calculates Word Error Rate (WER) between a reference transcript and hypothesis transcript
 * using word-level Levenshtein edit distance.
 *
 * Formula:
 * WER = (Substitutions + Deletions + Insertions) / ReferenceWordCount
 */
function tokenize(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^\w\s]|_/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

interface DpCell {
  cost: number;
  substitutions: number;
  deletions: number;
  insertions: number;
}

export function calculateWer(reference: string, hypothesis: string): WerResult {
  const refWords = tokenize(reference);
  const hypWords = tokenize(hypothesis);

  const m = refWords.length;
  const n = hypWords.length;

  if (m === 0) {
    return {
      wer: n === 0 ? 0 : 1,
      substitutions: 0,
      deletions: 0,
      insertions: n,
      referenceWordCount: 0,
    };
  }

  const dp: DpCell[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => ({
      cost: 0,
      substitutions: 0,
      deletions: 0,
      insertions: 0,
    }))
  );

  for (let i = 1; i <= m; i++) {
    dp[i][0] = {
      cost: i,
      substitutions: 0,
      deletions: i,
      insertions: 0,
    };
  }

  for (let j = 1; j <= n; j++) {
    dp[0][j] = {
      cost: j,
      substitutions: 0,
      deletions: 0,
      insertions: j,
    };
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (refWords[i - 1] === hypWords[j - 1]) {
        dp[i][j] = { ...dp[i - 1][j - 1] };
      } else {
        const sub = dp[i - 1][j - 1];
        const del = dp[i - 1][j];
        const ins = dp[i][j - 1];

        const subCost = sub.cost + 1;
        const delCost = del.cost + 1;
        const insCost = ins.cost + 1;

        if (subCost <= delCost && subCost <= insCost) {
          dp[i][j] = {
            cost: subCost,
            substitutions: sub.substitutions + 1,
            deletions: sub.deletions,
            insertions: sub.insertions,
          };
        } else if (delCost <= insCost) {
          dp[i][j] = {
            cost: delCost,
            substitutions: del.substitutions,
            deletions: del.deletions + 1,
            insertions: del.insertions,
          };
        } else {
          dp[i][j] = {
            cost: insCost,
            substitutions: ins.substitutions,
            deletions: ins.deletions,
            insertions: ins.insertions + 1,
          };
        }
      }
    }
  }

  const resultCell = dp[m][n];
  const wer = (resultCell.substitutions + resultCell.deletions + resultCell.insertions) / m;

  return {
    wer,
    substitutions: resultCell.substitutions,
    deletions: resultCell.deletions,
    insertions: resultCell.insertions,
    referenceWordCount: m,
  };
}
