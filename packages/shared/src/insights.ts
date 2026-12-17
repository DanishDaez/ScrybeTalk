/**
 * ==============================================================================
 * Shared Types for Phase 8: Insights & Cross-Transcript Agent
 * ==============================================================================
 *
 * REQUIREMENTS (PROJECT_PLAN.md Phase 8):
 * - Structured per-transcript insights: Overview, Topics, Per-speaker key points,
 *   Decisions, Action items, Open questions.
 * - Every claim must cite segment IDs or timestamps.
 * - UI links citations directly to the audio player.
 * - Multi-tenant security: user ID filtering enforced in code for every tool.
 * - Read-only chat agent tools: search_transcripts, get_segments, list_action_items.
 */

export interface TranscriptCitation {
  jobId: string;
  jobTitle: string;
  timestamp: number; // in seconds
  speaker?: number;
  quote?: string;
}

export interface TopicInsight {
  title: string;
  summary: string;
  timestamp: number;
}

export interface SpeakerKeyPoint {
  point: string;
  timestamp: number;
}

export interface SpeakerInsight {
  speaker: number;
  speakerName?: string;
  points: SpeakerKeyPoint[];
}

export interface DecisionInsight {
  decision: string;
  timestamp: number;
}

export interface ActionItemInsight {
  item: string;
  assignee?: string;
  timestamp: number;
}

export interface OpenQuestionInsight {
  question: string;
  askedBy?: string;
  timestamp: number;
}

export interface TranscriptAnalysis {
  overview: string;
  topics: TopicInsight[];
  speakerKeyPoints: SpeakerInsight[];
  decisions: DecisionInsight[];
  actionItems: ActionItemInsight[];
  openQuestions: OpenQuestionInsight[];
  generatedAt: string;
}

export interface SearchTranscriptsResult {
  jobId: string;
  jobTitle: string;
  turnIndex: number;
  speaker: number;
  start: number;
  end: number;
  text: string;
  score?: number;
}

export interface CrossTranscriptActionItem {
  jobId: string;
  jobTitle: string;
  item: string;
  assignee?: string;
  timestamp: number;
}

export interface AgentChatMessage {
  role: "user" | "assistant";
  content: string;
  citations?: TranscriptCitation[];
  timestamp?: string;
}

export interface ChatAgentRequest {
  message: string;
  history?: AgentChatMessage[];
  userId?: string;
}

export interface ChatAgentResponse {
  reply: string;
  citations: TranscriptCitation[];
  toolsUsed: string[];
}
