import type { Turn, Transcript } from "./types";

/**
 * ==============================================================================
 * Live Streaming Protocol Types (WebSocket)
 * ==============================================================================
 *
 * PROTOCOL SPECIFICATION (PROJECT_PLAN.md Phase 7):
 * ------------------------------------------------
 * 1. Handshake:
 *    Client connects to ws://<host>/ws/live.
 *    Client sends LiveClientStartMessage: { type: "start", language: "en-US" }
 *    Server replies LiveServerReadyMessage: { type: "ready", sessionId: string }
 *
 * 2. Streaming Audio:
 *    Client streams binary 16 kHz 16-bit mono PCM chunks via WebSocket.
 *
 * 3. Incremental Turn Output:
 *    Server emits LiveServerPartialMessage while speech is ongoing in the current turn.
 *    Once a speech segment concludes, Server emits LiveServerFinalMessage.
 *
 * 4. Completion:
 *    Client sends LiveClientStopMessage: { type: "stop" }
 *    Server saves the audio and final turns as a Job and Transcript record,
 *    and replies with LiveServerSavedMessage: { type: "saved", jobId, transcript }.
 */

export interface LiveClientStartMessage {
  type: "start";
  language?: string;
}

export interface LiveClientStopMessage {
  type: "stop";
}

export interface LiveClientSpeechMessage {
  type: "speech";
  text: string;
  isFinal: boolean;
  start?: number;
  end?: number;
  speaker?: number;
}

export type LiveClientMessage =
  LiveClientStartMessage | LiveClientStopMessage | LiveClientSpeechMessage;

export interface LiveServerReadyMessage {
  type: "ready";
  sessionId: string;
}

export interface LiveServerPartialMessage {
  type: "partial";
  speaker: number;
  text: string;
  start: number;
  end: number;
}

export interface LiveServerFinalMessage {
  type: "final";
  turn: Turn;
}

export interface LiveServerSavedMessage {
  type: "saved";
  jobId: string;
  transcript: Transcript;
}

export interface LiveServerErrorMessage {
  type: "error";
  error: string;
}

export type LiveServerMessage =
  | LiveServerReadyMessage
  | LiveServerPartialMessage
  | LiveServerFinalMessage
  | LiveServerSavedMessage
  | LiveServerErrorMessage;
