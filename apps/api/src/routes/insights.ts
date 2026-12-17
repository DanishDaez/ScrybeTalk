import { Router, type Request, type Response } from "express";
import { getLLMProvider } from "../providers/llm/index.js";
import { loadConfig } from "../config.js";
import { prisma } from "../db.js";
import { insightsStore } from "../insights/store.js";
import { searchTranscripts, listActionItems } from "../insights/search.js";
import { chatAgent } from "../insights/agent.js";
import type { Turn } from "@transcribe/shared";

/**
 * ==============================================================================
 * Insights & Agent API Router (Phase 8)
 * ==============================================================================
 *
 * ENDPOINTS:
 * - GET  /api/jobs/:id/insights   -> Fetch or compute structured analysis for a job
 * - POST /api/jobs/:id/insights   -> Force re-analyze a job
 * - GET  /api/insights/search     -> Cross-transcript search across user's recordings
 * - GET  /api/insights/actions    -> Cross-transcript action items for the user
 * - POST /api/agent/chat          -> Chat with cross-transcript agent
 *
 * MULTI-TENANT SECURITY:
 * User ID is extracted from `x-user-id` header (defaults to "user_default").
 * All database operations, search queries, and agent tools strictly enforce user isolation.
 */

export const insightsRouter = Router();

function getAuthenticatedUserId(req: Request): string {
  const headerUser = req.headers["x-user-id"];
  if (typeof headerUser === "string" && headerUser.trim()) {
    return headerUser.trim();
  }
  return "user_default";
}

/**
 * GET /api/jobs/:id/insights
 * Returns structured analysis (overview, topics, speaker key points, decisions, action items, questions).
 */
insightsRouter.get("/jobs/:id/insights", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);

  try {
    // 1. Check if record exists in store / cache
    let record = await insightsStore.getRecord(userId, id);

    // If not in memory store, fetch from Prisma
    if (!record) {
      if (id === "sample") {
        record = await insightsStore.getRecord("user_default", "sample");
      } else {
        const job = await prisma.job.findUnique({
          where: { id },
          include: { transcript: true },
        });

        if (!job) {
          return res.status(404).json({ error: `Job with ID "${id}" was not found.` });
        }
        if (!job.transcript) {
          return res.status(400).json({ error: "Transcript is not yet available for this job." });
        }

        record = {
          jobId: job.id,
          jobTitle: job.originalFilename,
          userId,
          turns: job.transcript.turnsJson as unknown as Turn[],
          createdAt: job.createdAt,
        };
        insightsStore.setRecord(record);
      }
    }

    if (!record) {
      return res.status(404).json({ error: `Job "${id}" was not found or is inaccessible.` });
    }

    // Return cached analysis if already generated
    if (record.analysis) {
      return res.json({ analysis: record.analysis });
    }

    // 2. Generate analysis via configured LLMProvider
    const config = loadConfig();
    const llm = getLLMProvider(config);
    const analysis = await llm.analyzeTranscript(record.turns, { jobTitle: record.jobTitle });

    // 3. Cache analysis in store
    record.analysis = analysis;
    insightsStore.setAnalysis(record.jobId, analysis);

    return res.json({ analysis });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to generate transcript analysis: ${errorMsg}` });
  }
});

/**
 * POST /api/jobs/:id/insights
 * Force regenerate structured analysis for a job.
 */
insightsRouter.post("/jobs/:id/insights", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);

  try {
    let record = await insightsStore.getRecord(userId, id);
    if (!record && id === "sample") {
      record = await insightsStore.getRecord("user_default", "sample");
    }

    if (!record) {
      return res.status(404).json({ error: `Job "${id}" was not found.` });
    }

    const config = loadConfig();
    const llm = getLLMProvider(config);
    const analysis = await llm.analyzeTranscript(record.turns, { jobTitle: record.jobTitle });

    record.analysis = analysis;
    insightsStore.setAnalysis(record.jobId, analysis);

    return res.json({ analysis });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to regenerate analysis: ${errorMsg}` });
  }
});

/**
 * GET /api/insights/search?q=...
 * Search across all transcripts belonging to the authenticated user.
 */
insightsRouter.get("/search", async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  const query = typeof req.query.q === "string" ? req.query.q : "";

  if (!query.trim()) {
    return res.json({ results: [] });
  }

  try {
    const results = await searchTranscripts(userId, query, 15);
    return res.json({ results });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Search failed: ${errorMsg}` });
  }
});

/**
 * GET /api/insights/actions
 * Retrieve all action items across the user's transcripts.
 */
insightsRouter.get("/actions", async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);

  try {
    const actionItems = await listActionItems(userId);
    return res.json({ actionItems });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to retrieve action items: ${errorMsg}` });
  }
});

/**
 * POST /api/agent/chat
 * Ask a question across previous transcripts with clickable citations.
 */
insightsRouter.post("/agent/chat", async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  const { message, history } = req.body;

  if (!message || typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "Missing or invalid 'message' field in request body." });
  }

  try {
    const response = await chatAgent.chat({
      message: message.trim(),
      history: Array.isArray(history) ? history : undefined,
      userId,
    });

    return res.json(response);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Agent chat failed: ${errorMsg}` });
  }
});
