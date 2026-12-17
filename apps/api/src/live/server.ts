import type { Server as HttpServer } from "node:http";
import { WebSocketServer, type WebSocket, type RawData } from "ws";
import type { LiveClientMessage } from "@transcribe/shared";
import { LiveSession } from "./session.js";

/**
 * ==============================================================================
 * WebSocket Live Transcription Server (/ws/live) — Production
 * ==============================================================================
 *
 * FEATURES:
 * - Binary PCM audio streaming from client AudioWorklet
 * - JSON text control messages (start, speech, stop)
 * - Heartbeat ping/pong to detect dead connections (30s interval)
 * - Session cleanup on disconnect with graceful finalization
 * - Maximum session duration guard (30 minutes)
 * - Concurrent session limiting per server instance
 */

const MAX_SESSION_DURATION_MS = 30 * 60 * 1000; // 30 minutes
const HEARTBEAT_INTERVAL_MS = 30_000;
const PONG_TIMEOUT_MS = 10_000;
const MAX_CONCURRENT_SESSIONS = 10;

export function setupLiveWebSocketServer(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws/live" });
  const activeSessions = new Map<WebSocket, LiveSession>();

  // Heartbeat: ping all clients every 30 seconds
  const heartbeatInterval = setInterval(() => {
    for (const [ws, session] of activeSessions) {
      // Check if session has exceeded maximum duration
      const elapsed = Date.now() - (session.lastActivity - session.durationSeconds * 1000);
      if (elapsed > MAX_SESSION_DURATION_MS) {
        console.info(`[LiveWSS] Session ${session.sessionId} exceeded max duration, finalizing.`);
        session
          .finalizeSession()
          .catch(() => {})
          .finally(() => {
            activeSessions.delete(ws);
            if (ws.readyState === ws.OPEN) ws.close(1000, "Session duration exceeded");
          });
        continue;
      }

      // Ping to detect dead connections
      if (ws.readyState === ws.OPEN) {
        let pongReceived = false;
        const pongHandler = () => {
          pongReceived = true;
        };
        ws.once("pong", pongHandler);
        ws.ping();

        setTimeout(() => {
          ws.removeListener("pong", pongHandler);
          if (!pongReceived && ws.readyState === ws.OPEN) {
            console.warn(`[LiveWSS] Session ${session.sessionId} pong timeout, terminating.`);
            ws.terminate();
          }
        }, PONG_TIMEOUT_MS);
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  wss.on("close", () => {
    clearInterval(heartbeatInterval);
  });

  wss.on("connection", (ws: WebSocket) => {
    const sessionId = `live_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    let session: LiveSession | null = null;

    ws.on("message", async (data: RawData, isBinary: boolean) => {
      // 1. Binary frames represent 16 kHz 16-bit PCM audio chunks
      if (isBinary) {
        if (session) {
          const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
          session.appendAudioChunk(chunk);
        }
        return;
      }

      // 2. Text frames represent protocol control messages
      try {
        const text = data.toString("utf-8");
        const msg = JSON.parse(text) as LiveClientMessage;

        if (msg.type === "start") {
          // Check concurrent session limit
          if (activeSessions.size >= MAX_CONCURRENT_SESSIONS) {
            ws.send(
              JSON.stringify({
                type: "error",
                error: `Server has reached maximum concurrent sessions (${MAX_CONCURRENT_SESSIONS}). Please try again later.`,
              })
            );
            return;
          }

          session = new LiveSession(sessionId, msg.language ?? "en-US", ws);
          activeSessions.set(ws, session);

          session.sendMessage({
            type: "ready",
            sessionId,
          });

          console.info(
            `[LiveWSS] Session started: ${sessionId} (language: ${msg.language ?? "en-US"}, active: ${activeSessions.size})`
          );
        } else if (msg.type === "speech") {
          if (session) {
            session.handleClientSpeech(msg.text, msg.isFinal, msg.start, msg.end, msg.speaker);
          }
        } else if (msg.type === "stop") {
          if (session) {
            try {
              await session.finalizeSession();
              console.info(`[LiveWSS] Session finalized: ${sessionId}`);
            } catch (err) {
              const errorMsg = err instanceof Error ? err.message : String(err);
              console.error(`[LiveWSS] Finalization error: ${errorMsg}`);
              session.sendMessage({ type: "error", error: errorMsg });
            }
            activeSessions.delete(ws);
            session = null;
          }
        }
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: "error", error: errorMsg }));
        }
      }
    });

    ws.on("close", async () => {
      if (session) {
        try {
          await session.finalizeSession();
          console.info(`[LiveWSS] Session saved on disconnect: ${sessionId}`);
        } catch (err) {
          console.warn(
            `[LiveWSS] Finalization on close failed for ${sessionId}:`,
            err instanceof Error ? err.message : String(err)
          );
        }
        activeSessions.delete(ws);
        session = null;
      }
    });

    ws.on("error", (err) => {
      console.warn(`[LiveWSS] Socket error on session ${sessionId}:`, err.message);
    });
  });

  return wss;
}
