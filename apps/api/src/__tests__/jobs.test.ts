import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { app } from "../index.js";
import { FixtureProvider } from "../providers/fixture.js";
import { AudioDurationExceededError } from "../services/audio.js";

// Mock Prisma database methods to test controller logic in isolation
vi.mock("../db.js", () => {
  const mockJobs = new Map<string, Record<string, unknown>>();
  const mockTranscripts = new Map<string, Record<string, unknown>>();
  const mockTranslations = new Map<string, Record<string, unknown>>();
  const translationKey = (jobId: string, targetLanguage: string) => `${jobId}:${targetLanguage}`;

  const prismaMock = {
    job: {
      create: vi.fn(async ({ data }) => {
        const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const record = {
          id,
          userId: data.userId ?? "user_default",
          status: data.status ?? "queued",
          originalFilename: data.originalFilename,
          mimeType: data.mimeType,
          filePath: data.filePath,
          normalizedPath: data.normalizedPath ?? null,
          duration: data.duration ?? null,
          language: data.language ?? "en-US",
          error: data.error ?? null,
          attempts: data.attempts ?? 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockJobs.set(id, record);
        return record;
      }),
      findMany: vi.fn(async ({ where }) => {
        const records = Array.from(mockJobs.values());
        if (where?.userId) {
          return records.filter((r) => r.userId === where.userId);
        }
        return records;
      }),
      findUnique: vi.fn(async ({ where, include }) => {
        const record = mockJobs.get(where.id);
        if (!record) return null;
        if (include?.transcript) {
          return {
            ...record,
            transcript: mockTranscripts.get(where.id) ?? null,
          };
        }
        return record;
      }),
      update: vi.fn(async ({ where, data }) => {
        const record = mockJobs.get(where.id);
        if (!record) throw new Error("Record not found");
        const updated = {
          ...record,
          ...data,
          updatedAt: new Date(),
        };
        mockJobs.set(where.id, updated);
        return updated;
      }),
      upsert: vi.fn(async ({ where, create, update }) => {
        const existing = mockJobs.get(where.id);
        if (existing) {
          const merged = { ...existing, ...update, updatedAt: new Date() };
          mockJobs.set(where.id, merged);
          return merged;
        }
        const record = {
          id: where.id,
          userId: create.userId ?? "user_default",
          status: create.status ?? "queued",
          originalFilename: create.originalFilename,
          mimeType: create.mimeType,
          filePath: create.filePath,
          normalizedPath: create.normalizedPath ?? null,
          duration: create.duration ?? null,
          language: create.language ?? "en-US",
          error: create.error ?? null,
          attempts: create.attempts ?? 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockJobs.set(record.id, record);
        return record;
      }),
      delete: vi.fn(async ({ where }) => {
        mockJobs.delete(where.id);
        mockTranscripts.delete(where.id);
        for (const [key, row] of mockTranslations.entries()) {
          if (row.jobId === where.id) mockTranslations.delete(key);
        }
        return { id: where.id };
      }),
    },
    transcript: {
      upsert: vi.fn(async ({ where, create, update }) => {
        const existing = mockTranscripts.get(where.jobId);
        const record = existing
          ? { ...existing, ...update }
          : {
              id: `tr_${Date.now()}`,
              userId: create?.userId ?? update?.userId ?? "user_default",
              ...create,
              createdAt: new Date(),
            };
        mockTranscripts.set(where.jobId, record);
        return record;
      }),
      findUnique: vi.fn(async ({ where }) => {
        return mockTranscripts.get(where.jobId) ?? null;
      }),
    },
    translation: {
      findUnique: vi.fn(async ({ where }) => {
        const { jobId, targetLanguage } = where.jobId_targetLanguage;
        return mockTranslations.get(translationKey(jobId, targetLanguage)) ?? null;
      }),
      findMany: vi.fn(async ({ where }) => {
        return Array.from(mockTranslations.values()).filter((row) => row.jobId === where.jobId);
      }),
      upsert: vi.fn(async ({ where, create, update }) => {
        const { jobId, targetLanguage } = where.jobId_targetLanguage;
        const key = translationKey(jobId, targetLanguage);
        const existing = mockTranslations.get(key);
        const record = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : {
              id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              ...create,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
        mockTranslations.set(key, record);
        return record;
      }),
      deleteMany: vi.fn(async ({ where }) => {
        let count = 0;
        for (const [key, row] of mockTranslations.entries()) {
          if (row.jobId === where.jobId) {
            mockTranslations.delete(key);
            count += 1;
          }
        }
        return { count };
      }),
    },
    $transaction: vi.fn(async (promises) => Promise.all(promises)),
  };

  return { prisma: prismaMock };
});

// Mock in-process queue so HTTP route tests do not trigger background FFmpeg execution
vi.mock("../queue/jobs.js", () => ({
  TRANSCRIPTION_QUEUE_NAME: "transcription-jobs",
  enqueueTranscriptionJob: vi.fn(async () => {}),
  getTranscriptionQueue: vi.fn(),
}));

describe("Phase 2: FixtureProvider", () => {
  it("loads sample transcript turns without requiring a GPU", async () => {
    const provider = new FixtureProvider();
    const result = await provider.transcribe("dummy-path.wav", { language: "en-US" });

    expect(result.language).toBe("en-US");
    expect(result.turns).toBeDefined();
    expect(result.turns.length).toBeGreaterThan(0);
    expect(result.turns[0]).toHaveProperty("speaker");
    expect(result.turns[0]).toHaveProperty("start");
    expect(result.turns[0]).toHaveProperty("end");
    expect(result.turns[0]).toHaveProperty("text");
  });
});

describe("Phase 2: Audio Normalisation & Duration Limits", () => {
  it("formats AudioDurationExceededError correctly", () => {
    const err = new AudioDurationExceededError(750, 600);
    expect(err.message).toContain(
      "Audio duration (750.0s) exceeds maximum allowed duration (600s)"
    );
    expect(err.duration).toBe(750);
    expect(err.maxDuration).toBe(600);
  });
});

describe("Phase 2: Jobs API Endpoints", () => {
  it("POST /api/jobs rejects request when no file is uploaded", async () => {
    const res = await request(app).post("/api/jobs");
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("No file uploaded");
  });

  it("POST /api/jobs rejects unsupported file formats with clear error", async () => {
    const res = await request(app)
      .post("/api/jobs")
      .attach("file", Buffer.from("this is a text file"), "notes.txt");

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Unsupported file format");
    expect(res.body.error).toContain("Allowed formats");
  });

  it("POST /api/jobs accepts valid audio file and returns 201 with status 'queued'", async () => {
    // Read a slice of clip1.wav or dummy WAV header
    const dummyWav = Buffer.from("RIFF....WAVEfmt ....data....");
    const res = await request(app)
      .post("/api/jobs")
      .field("language", "en-US")
      .attach("file", dummyWav, "recording.wav");

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("id");
    expect(res.body.status).toBe("queued");
    expect(res.body.originalFilename).toBe("recording.wav");
    expect(res.body.language).toBe("en-US");
    expect(res.body).toHaveProperty("createdAt");
  });

  it("GET /api/jobs/:id returns 404 for unknown job ID", async () => {
    const res = await request(app).get("/api/jobs/unknown-id");
    expect(res.status).toBe(404);
    expect(res.body.error).toContain("not found");
  });

  it("GET /api/jobs/:id/transcript returns 400 when job is still queued or processing", async () => {
    // 1. Create a job
    const dummyWav = Buffer.from("RIFF....WAVEfmt ....data....");
    const createRes = await request(app).post("/api/jobs").attach("file", dummyWav, "meeting.mp3");

    const jobId = createRes.body.id;

    // 2. Fetch transcript immediately (status is queued)
    const transcriptRes = await request(app).get(`/api/jobs/${jobId}/transcript`);
    expect(transcriptRes.status).toBe(400);
    expect(transcriptRes.body.error).toContain("Transcript is not ready");
    expect(transcriptRes.body.status).toBe("queued");
  });

  it("Job status transitions: queued -> processing -> done with transcript retrieval", async () => {
    const { prisma } = await import("../db.js");

    // 1. Upload a file
    const dummyWav = Buffer.from("RIFF....WAVEfmt ....data....");
    const createRes = await request(app).post("/api/jobs").attach("file", dummyWav, "dialogue.wav");

    const jobId = createRes.body.id;
    expect(createRes.body.status).toBe("queued");

    // 2. Simulate worker setting status to 'processing'
    await prisma.job.update({
      where: { id: jobId },
      data: { status: "processing" },
    });

    const processingRes = await request(app).get(`/api/jobs/${jobId}`);
    expect(processingRes.status).toBe(200);
    expect(processingRes.body.status).toBe("processing");

    // 3. Simulate worker completing transcription and saving transcript
    const fixtureProvider = new FixtureProvider();
    const result = await fixtureProvider.transcribe("dummy.wav");

    await prisma.transcript.upsert({
      where: { jobId },
      create: {
        jobId,
        turnsJson: result.turns as unknown as object,
        provider: "fixture",
      },
      update: {},
    });

    await prisma.job.update({
      where: { id: jobId },
      data: { status: "done", duration: 101.5 },
    });

    // 4. Verify GET /api/jobs/:id returns status 'done' and duration
    const doneRes = await request(app).get(`/api/jobs/${jobId}`);
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.status).toBe("done");
    expect(doneRes.body.duration).toBe(101.5);

    // 5. Verify GET /api/jobs/:id/transcript returns the speaker turns
    const transcriptRes = await request(app).get(`/api/jobs/${jobId}/transcript`);
    expect(transcriptRes.status).toBe(200);
    expect(transcriptRes.body.status).toBe("done");
    expect(transcriptRes.body.provider).toBe("fixture");
    expect(Array.isArray(transcriptRes.body.turns)).toBe(true);
    expect(transcriptRes.body.turns.length).toBeGreaterThan(0);
    expect(transcriptRes.body.turns[0].text).toContain("multi speaker dialogue");
  });

  it("DELETE /api/jobs/:id removes job and cascade deletes", async () => {
    const dummyWav = Buffer.from("RIFF....WAVEfmt ....data....");
    const createRes = await request(app)
      .post("/api/jobs")
      .attach("file", dummyWav, "delete-me.wav");

    const jobId = createRes.body.id;

    // Delete the job
    const deleteRes = await request(app).delete(`/api/jobs/${jobId}`);
    expect(deleteRes.status).toBe(204);

    // Verify it is gone
    const fetchRes = await request(app).get(`/api/jobs/${jobId}`);
    expect(fetchRes.status).toBe(404);
  });

  describe("Phase 10: Multi-Tenant Database Isolation", () => {
    it("enforces strict user isolation: User B cannot access or delete User A's jobs", async () => {
      const dummyWav = Buffer.from("RIFF....WAVEfmt ....data....");

      // 1. User A (Alice) uploads a private audio recording
      const aliceUpload = await request(app)
        .post("/api/jobs")
        .set("x-user-id", "user_alice")
        .attach("file", dummyWav, "alice-confidential.wav");

      expect(aliceUpload.status).toBe(201);
      const aliceJobId = aliceUpload.body.id;
      expect(aliceUpload.body.userId).toBe("user_alice");

      // 2. User B (Bob) attempts to view Alice's job -> 404 Not Found
      const bobJobView = await request(app)
        .get(`/api/jobs/${aliceJobId}`)
        .set("x-user-id", "user_bob");

      expect(bobJobView.status).toBe(404);
      expect(bobJobView.body.error).toContain("was not found");

      // 3. User B attempts to access Alice's transcript -> 404 Not Found
      const bobTranscriptView = await request(app)
        .get(`/api/jobs/${aliceJobId}/transcript`)
        .set("x-user-id", "user_bob");

      expect(bobTranscriptView.status).toBe(404);

      // 4. User B attempts to stream Alice's audio -> 404 Not Found
      const bobAudioStream = await request(app)
        .get(`/api/jobs/${aliceJobId}/audio`)
        .set("x-user-id", "user_bob");

      expect(bobAudioStream.status).toBe(404);

      // 5. User B attempts to delete Alice's job -> 404 Not Found
      const bobDelete = await request(app)
        .delete(`/api/jobs/${aliceJobId}`)
        .set("x-user-id", "user_bob");

      expect(bobDelete.status).toBe(404);

      // 6. User A (Alice) can view her own job
      const aliceJobView = await request(app)
        .get(`/api/jobs/${aliceJobId}`)
        .set("x-user-id", "user_alice");

      expect(aliceJobView.status).toBe(200);
      expect(aliceJobView.body.id).toBe(aliceJobId);

      // 7. GET /api/jobs only lists the requesting user's jobs
      const aliceJobList = await request(app).get("/api/jobs").set("x-user-id", "user_alice");

      expect(aliceJobList.status).toBe(200);
      expect(aliceJobList.body.jobs.every((j: any) => j.userId === "user_alice")).toBe(true);

      const bobJobList = await request(app).get("/api/jobs").set("x-user-id", "user_bob");

      expect(bobJobList.status).toBe(200);
      expect(bobJobList.body.jobs.some((j: any) => j.id === aliceJobId)).toBe(false);

      // 8. User A (Alice) can delete her own job
      const aliceDelete = await request(app)
        .delete(`/api/jobs/${aliceJobId}`)
        .set("x-user-id", "user_alice");

      expect(aliceDelete.status).toBe(204);
    });
  });
});

describe("Phase 10: Persistent Translations (PostgreSQL)", () => {
  /**
   * Uploads a job, saves a fixture transcript, and marks the job done so the
   * translate route will accept it.
   */
  async function createCompletedJob(userId = "user_default"): Promise<string> {
    const { prisma } = await import("../db.js");
    const dummyWav = Buffer.from("RIFF....WAVEfmt ....data....");
    const upload = await request(app)
      .post("/api/jobs")
      .set("x-user-id", userId)
      .attach("file", dummyWav, "translate-me.wav");

    const jobId = upload.body.id as string;
    const fixture = new FixtureProvider();
    const result = await fixture.transcribe("dummy.wav");

    await prisma.transcript.upsert({
      where: { jobId },
      create: {
        jobId,
        userId,
        turnsJson: result.turns as unknown as object,
        provider: "fixture",
      },
      update: {},
    });

    await prisma.job.update({ where: { id: jobId }, data: { status: "done" } });

    return jobId;
  }

  it("stores a translation and serves it from the database on repeat requests", async () => {
    const jobId = await createCompletedJob();

    const first = await request(app)
      .post(`/api/jobs/${jobId}/translate`)
      .send({ targetLanguage: "es" });

    expect(first.status).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(Array.isArray(first.body.turns)).toBe(true);
    expect(first.body.turns.length).toBeGreaterThan(0);

    const second = await request(app)
      .post(`/api/jobs/${jobId}/translate`)
      .send({ targetLanguage: "es" });

    expect(second.status).toBe(200);
    expect(second.body.cached).toBe(true);
    expect(second.body.turns).toEqual(first.body.turns);

    const list = await request(app).get(`/api/jobs/${jobId}/translations`);
    expect(list.status).toBe(200);
    expect(list.body.availableLanguages).toEqual(["es"]);
  });

  it("treats language codes case-insensitively so one language has one row", async () => {
    const jobId = await createCompletedJob();

    const upper = await request(app)
      .post(`/api/jobs/${jobId}/translate`)
      .send({ targetLanguage: "FR" });

    expect(upper.status).toBe(200);
    expect(upper.body.targetLanguage).toBe("fr");
    expect(upper.body.cached).toBe(false);

    const lower = await request(app)
      .post(`/api/jobs/${jobId}/translate`)
      .send({ targetLanguage: "fr" });

    expect(lower.status).toBe(200);
    expect(lower.body.cached).toBe(true);

    const list = await request(app).get(`/api/jobs/${jobId}/translations`);
    expect(list.body.availableLanguages).toEqual(["fr"]);
  });

  it("does not leak translations across tenants", async () => {
    const jobId = await createCompletedJob("user_alice");

    const aliceTranslate = await request(app)
      .post(`/api/jobs/${jobId}/translate`)
      .set("x-user-id", "user_alice")
      .send({ targetLanguage: "es" });
    expect(aliceTranslate.status).toBe(200);

    const bobTranslate = await request(app)
      .post(`/api/jobs/${jobId}/translate`)
      .set("x-user-id", "user_bob")
      .send({ targetLanguage: "es" });
    expect(bobTranslate.status).toBe(404);

    const bobList = await request(app)
      .get(`/api/jobs/${jobId}/translations`)
      .set("x-user-id", "user_bob");
    expect(bobList.status).toBe(404);
  });

  it("rejects unsupported target languages before touching the database", async () => {
    const res = await request(app)
      .post("/api/jobs/does-not-exist/translate")
      .send({ targetLanguage: "klingon" });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Unsupported target language");
  });

  it("persists the sample demo translation under a hidden system-owned job", async () => {
    const first = await request(app)
      .post("/api/jobs/sample/translate")
      .send({ targetLanguage: "de" });

    expect(first.status).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(Array.isArray(first.body.turns)).toBe(true);

    const second = await request(app)
      .post("/api/jobs/sample/translate")
      .send({ targetLanguage: "de" });

    expect(second.status).toBe(200);
    expect(second.body.cached).toBe(true);

    // The hidden parent row must never appear in a user's job list.
    const list = await request(app).get("/api/jobs").set("x-user-id", "user_default");
    expect(list.body.jobs.some((job: { id: string }) => job.id === "sample")).toBe(false);
  });
});
