export interface SpeakerSegment {
  speaker: number | string;
  start: number;
  end: number;
}

export interface DerResult {
  /** Diarization Error Rate as a percentage (0 to 100) */
  derPercentage: number;
  /** Diarization Error Rate as a decimal ratio (0.0 to 1.0+) */
  der: number;
  /** Total duration of missed speech in seconds (reference speech omitted in hypothesis) */
  missedSpeechSeconds: number;
  /** Total duration of false alarm speech in seconds (non-speech falsely attributed as speech) */
  falseAlarmSeconds: number;
  /** Total duration of speaker error in seconds (speech correctly detected but attributed to wrong speaker) */
  speakerErrorSeconds: number;
  /** Total reference speech duration in seconds */
  totalReferenceSpeechSeconds: number;
  /** Optimal mapping between hypothesis speaker IDs and reference speaker IDs */
  speakerMapping: Record<string, string>;
}

/**
 * Calculates Diarization Error Rate (DER) according to standard NIST RT evaluation criteria.
 *
 * FORMULA:
 * DER = (Missed Speech + False Alarm Speech + Speaker Confusion) / Total Reference Speech
 *
 * @param reference - Ground-truth speaker segments
 * @param hypothesis - Model-predicted speaker segments
 * @param step - Sampling step size in seconds for temporal discretization (default: 0.05s / 50ms)
 * @returns Comprehensive DerResult breakdown
 */
export function calculateDer(
  reference: SpeakerSegment[],
  hypothesis: SpeakerSegment[],
  step: number = 0.05
): DerResult {
  if (reference.length === 0) {
    const falseAlarm = hypothesis.reduce((acc, h) => acc + (h.end - h.start), 0);
    return {
      derPercentage: falseAlarm > 0 ? 100 : 0,
      der: falseAlarm > 0 ? 1.0 : 0.0,
      missedSpeechSeconds: 0,
      falseAlarmSeconds: Math.round(falseAlarm * 100) / 100,
      speakerErrorSeconds: 0,
      totalReferenceSpeechSeconds: 0,
      speakerMapping: {},
    };
  }

  // 1. Determine total timeline bounds
  const minTime = Math.min(
    Math.min(...reference.map((s) => s.start)),
    hypothesis.length > 0 ? Math.min(...hypothesis.map((s) => s.start)) : 0
  );
  const maxTime = Math.max(
    Math.max(...reference.map((s) => s.end)),
    hypothesis.length > 0 ? Math.max(...hypothesis.map((s) => s.end)) : 0
  );

  // 2. Find optimal speaker mapping between hypothesis speakers and reference speakers
  // Count co-occurrence overlap time between each (hypSpeaker, refSpeaker) pair
  const overlapMatrix = new Map<string, Map<string, number>>();

  for (const ref of reference) {
    for (const hyp of hypothesis) {
      const overlapStart = Math.max(ref.start, hyp.start);
      const overlapEnd = Math.min(ref.end, hyp.end);
      const overlap = Math.max(0, overlapEnd - overlapStart);

      if (overlap > 0) {
        const hypKey = String(hyp.speaker);
        const refKey = String(ref.speaker);

        if (!overlapMatrix.has(hypKey)) {
          overlapMatrix.set(hypKey, new Map());
        }
        const inner = overlapMatrix.get(hypKey)!;
        inner.set(refKey, (inner.get(refKey) ?? 0) + overlap);
      }
    }
  }

  // Greedy best-overlap bipartite matching
  const speakerMapping: Record<string, string> = {};
  const claimedRefSpeakers = new Set<string>();

  // Collect all pairs and sort descending by overlap duration
  const candidatePairs: Array<{ hyp: string; ref: string; overlap: number }> = [];
  for (const [hyp, refMap] of overlapMatrix.entries()) {
    for (const [ref, overlap] of refMap.entries()) {
      candidatePairs.push({ hyp, ref, overlap });
    }
  }
  candidatePairs.sort((a, b) => b.overlap - a.overlap);

  for (const pair of candidatePairs) {
    if (!speakerMapping[pair.hyp] && !claimedRefSpeakers.has(pair.ref)) {
      speakerMapping[pair.hyp] = pair.ref;
      claimedRefSpeakers.add(pair.ref);
    }
  }

  // 3. Discretized frame evaluation across timeline with midpoint sampling
  let totalRefTime = 0;
  let missedTime = 0;
  let falseAlarmTime = 0;
  let speakerErrorTime = 0;

  const totalFrames = Math.max(1, Math.round((maxTime - minTime) / step));
  for (let i = 0; i < totalFrames; i++) {
    // Sample at midpoint of each temporal frame to avoid edge artifacts
    const t = minTime + i * step + step / 2;

    const activeRef = reference.find((s) => t >= s.start && t < s.end);
    const activeHyp = hypothesis.find((s) => t >= s.start && t < s.end);

    const refSpeaking = activeRef !== undefined;
    const hypSpeaking = activeHyp !== undefined;

    if (refSpeaking) {
      totalRefTime += step;
    }

    if (refSpeaking && !hypSpeaking) {
      // Reference is speaking, hypothesis detects silence -> Missed Speech
      missedTime += step;
    } else if (!refSpeaking && hypSpeaking) {
      // Reference is silent, hypothesis detects speech -> False Alarm
      falseAlarmTime += step;
    } else if (refSpeaking && hypSpeaking) {
      // Both detect speech: check if mapped hypothesis speaker matches reference speaker
      const mappedHypSpeaker =
        speakerMapping[String(activeHyp.speaker)] ?? String(activeHyp.speaker);
      const actualRefSpeaker = String(activeRef.speaker);

      if (mappedHypSpeaker !== actualRefSpeaker) {
        speakerErrorTime += step;
      }
    }
  }

  const totalError = missedTime + falseAlarmTime + speakerErrorTime;
  const der = totalRefTime > 0 ? totalError / totalRefTime : 0;

  return {
    derPercentage: Math.round(der * 10000) / 100,
    der: Math.round(der * 1000) / 1000,
    missedSpeechSeconds: Math.round(missedTime * 100) / 100,
    falseAlarmSeconds: Math.round(falseAlarmTime * 100) / 100,
    speakerErrorSeconds: Math.round(speakerErrorTime * 100) / 100,
    totalReferenceSpeechSeconds: Math.round(totalRefTime * 100) / 100,
    speakerMapping,
  };
}
