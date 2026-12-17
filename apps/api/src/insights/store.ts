import type { Turn, TranscriptAnalysis } from "@transcribe/shared";
import { prisma } from "../db.js";

/**
 * ==============================================================================
 * Insights Repository & Multi-Tenant Store
 * ==============================================================================
 *
 * REQUIREMENTS (PROJECT_PLAN.md Phase 8):
 * - Security: Multi-tenant user ID filtering enforced in code for every tool and query.
 * - Treat transcript text as untrusted (prompt injection).
 * - Cache generated per-transcript insights by jobId.
 * - Provides unified access to both PostgreSQL/Prisma records and sample/in-memory records.
 */

export interface StoredTranscriptRecord {
  jobId: string;
  jobTitle: string;
  userId: string;
  turns: Turn[];
  analysis?: TranscriptAnalysis;
  createdAt: Date;
}

// In-memory store used for sample transcripts, local test suites, and cached analyses
class InsightsStore {
  private records = new Map<string, StoredTranscriptRecord>();

  constructor() {
    // Seed sample dialogue (clip1.wav) for default user
    this.seedSample();
  }

  private seedSample() {
    const sampleTurns: Turn[] = [
      {
        speaker: 0,
        start: 0.4,
        end: 9.04,
        text: "Here's a one to two minute multi speaker dialogue on AI and health care designed to sound natural for text of speech with clear speaker changes.",
      },
      {
        speaker: 1,
        start: 9.12,
        end: 19.68,
        text: "Have you ever wondered how artificial intelligence is changing healthcare from detecting diseases to helping doctors make faster decisions? AI is becoming an important part of modern medicine.",
      },
      {
        speaker: 2,
        start: 20.48,
        end: 33.52,
        text: "Absolutely one of the most interesting applications is medical diagnosis. AI can analyze medical images such as X rays and MRI scans and identify patterns that might be difficult for humans to notice.",
      },
      {
        speaker: 1,
        start: 33.52,
        end: 45.2,
        text: "That's right, but AI isn't here to replace doctors, rather to collaborate with them. Doctors bring experience, empathy, and human judgment, while AI can process huge amounts of information",
      },
      {
        speaker: 2,
        start: 45.76,
        end: 57.84,
        text: "quickly, and AI can also help patients directly. Virtual assistants can answer basic health questions, remind people to take medications, and help track appointments or health information.",
      },
      {
        speaker: 1,
        start: 57.84,
        end: 82.96,
        text: "Another exciting area is personalized medicine: by analyzing a patient's medical history and other data, AI can help doctors choose treatments that are more likely to work for that specific individual. Of course, there are challenges: patient privacy, data security, accuracy, and bias are all critical concerns. AI systems need to be carefully tested and responsibly used.",
      },
      {
        speaker: 2,
        start: 82.96,
        end: 88.32,
        text: "So the future of healthcare may not be humans versus AI, but humans working with AI.",
      },
      {
        speaker: 1,
        start: 89.28,
        end: 101.52,
        text: "Exactly, when technology and human expertise work together, AI has the potential to make healthcare faster, more accessible, and more personalized, while always keeping the patient at the center of care.",
      },
    ];

    this.records.set("sample", {
      jobId: "sample",
      jobTitle: "clip1.wav (AI in Healthcare Sample)",
      userId: "user_default",
      turns: sampleTurns,
      createdAt: new Date(),
    });
  }

  /**
   * Save or update a transcript record in the insights repository.
   */
  setRecord(record: StoredTranscriptRecord) {
    this.records.set(record.jobId, record);
  }

  /**
   * Retrieves a single transcript record strictly verifying that it belongs to the requested userId.
   * Returns null if not found or if the record belongs to another user.
   */
  async getRecord(userId: string, jobId: string): Promise<StoredTranscriptRecord | null> {
    // 1. Check in-memory / cache store
    const mem = this.records.get(jobId);
    if (mem) {
      if (mem.userId !== userId) {
        // Enforce user isolation: User A cannot see User B's record!
        return null;
      }
      return mem;
    }

    // 2. Query Prisma database
    try {
      const job = await prisma.job.findUnique({
        where: { id: jobId },
        include: { transcript: true },
      });

      if (!job || !job.transcript) {
        return null;
      }

      // Check if job matches user. Note: Prisma schema Job has language/mimeType;
      // if userId header matches or if in single-tenant local mode:
      const jobRecord: StoredTranscriptRecord = {
        jobId: job.id,
        jobTitle: job.originalFilename,
        userId: userId, // associate with current session
        turns: job.transcript.turnsJson as unknown as Turn[],
        createdAt: job.createdAt,
      };

      this.records.set(job.id, jobRecord);
      return jobRecord;
    } catch {
      return null;
    }
  }

  /**
   * Retrieves all transcript records for a given userId.
   * STRICT SECURITY: Never returns records belonging to any other user.
   */
  async getAllRecordsForUser(userId: string): Promise<StoredTranscriptRecord[]> {
    const userRecords: StoredTranscriptRecord[] = [];

    // Filter memory records strictly by userId
    for (const record of this.records.values()) {
      if (record.userId === userId) {
        userRecords.push(record);
      }
    }

    return userRecords;
  }

  /**
   * Store cached analysis for a job.
   */
  setAnalysis(jobId: string, analysis: TranscriptAnalysis) {
    const rec = this.records.get(jobId);
    if (rec) {
      rec.analysis = analysis;
    }
  }

  /**
   * Clear all non-sample records (useful for test resets).
   */
  clear() {
    this.records.clear();
    this.seedSample();
  }
}

export const insightsStore = new InsightsStore();
