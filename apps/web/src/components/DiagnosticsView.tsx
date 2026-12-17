"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Activity,
  CheckCircle2,
  AlertCircle,
  Play,
  Square,
  Copy,
  Check,
  RefreshCw,
  Clock,
  Radio,
  FileAudio,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { fetchHealth } from "../lib/api";

interface DiagnosticLogItem {
  id: string;
  time: string;
  level: "info" | "success" | "warn" | "error";
  message: string;
  detail?: string;
}

interface PipelineMetrics {
  apiHealthLatencyMs: number | null;
  wsHandshakeMs: number | null;
  firstPartialMs: number | null;
  finalTurnMs: number | null;
  audioPacketsSent: number;
  micRmsLevel: number;
  audioWorkletActive: boolean;
}

export function DiagnosticsView() {
  const [isRunning, setIsRunning] = useState(false);
  const [logs, setLogs] = useState<DiagnosticLogItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [activeTest, setActiveTest] = useState<"idle" | "mic" | "ws" | "wav">("idle");

  const [metrics, setMetrics] = useState<PipelineMetrics>({
    apiHealthLatencyMs: null,
    wsHandshakeMs: null,
    firstPartialMs: null,
    finalTurnMs: null,
    audioPacketsSent: 0,
    micRmsLevel: 0,
    audioWorkletActive: false,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);

  function addLog(level: DiagnosticLogItem["level"], message: string, detail?: string) {
    const item: DiagnosticLogItem = {
      id: Math.random().toString(36).substring(2, 9),
      time: new Date().toLocaleTimeString(),
      level,
      message,
      detail,
    };
    setLogs((prev) => [item, ...prev]);
  }

  // Initial API health check on mount
  useEffect(() => {
    checkApiHealth();
  }, []);

  async function checkApiHealth() {
    addLog("info", "Checking API server health endpoint...");
    const start = performance.now();
    try {
      const res = await fetchHealth();
      const latency = Math.round(performance.now() - start);
      setMetrics((m) => ({ ...m, apiHealthLatencyMs: latency }));
      if (res.ok) {
        addLog("success", "API server is healthy and responding", `${latency}ms`);
      } else {
        addLog("warn", "API health check returned unexpected body");
      }
    } catch (err) {
      addLog("error", "API health check failed", err instanceof Error ? err.message : String(err));
    }
  }

  // ─── Test 1: Microphone & AudioWorklet Hardware Test ─────────────────────────
  async function runMicTest() {
    stopCurrentTest();
    setActiveTest("mic");
    setIsRunning(true);
    addLog("info", "Starting Microphone & AudioWorklet diagnostic test...");

    if (!navigator.mediaDevices?.getUserMedia) {
      addLog("error", "MediaDevices API is not supported in this browser");
      setIsRunning(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      mediaStreamRef.current = stream;
      addLog("success", "Microphone access granted by user");

      const audioCtx = new (
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )({
        sampleRate: 16000,
      });
      audioContextRef.current = audioCtx;

      addLog("info", `AudioContext initialized at ${audioCtx.sampleRate} Hz sample rate`);

      await audioCtx.audioWorklet.addModule("/audio-processor.js");
      addLog("success", "AudioWorklet processor module loaded successfully");

      const source = audioCtx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(audioCtx, "pcm16-audio-processor");
      workletRef.current = worklet;

      let packets = 0;
      worklet.port.onmessage = (event) => {
        if (event.data?.type === "pcm16") {
          packets++;
          const pcmBuffer = event.data.buffer as ArrayBuffer;
          const int16Array = new Int16Array(pcmBuffer);
          let sumSquares = 0;
          for (let i = 0; i < int16Array.length; i += 4) {
            sumSquares += int16Array[i] * int16Array[i];
          }
          const rms = Math.min(
            100,
            Math.round(Math.sqrt(sumSquares / (int16Array.length / 4)) / 300)
          );

          setMetrics((m) => ({
            ...m,
            audioPacketsSent: packets,
            micRmsLevel: rms,
            audioWorkletActive: true,
          }));

          if (packets === 1) {
            addLog("success", "AudioWorklet emitted first 16kHz 16-bit PCM chunk");
          }
        }
      };

      source.connect(worklet);
      addLog("info", "Audio pipeline connected. Speak into microphone to observe audio levels...");
    } catch (err) {
      addLog(
        "error",
        "Microphone diagnostic failed",
        err instanceof Error ? err.message : String(err)
      );
      setIsRunning(false);
    }
  }

  // ─── Test 2: Live WebSocket Streaming Test ──────────────────────────────────
  async function runWebSocketStreamTest() {
    stopCurrentTest();
    setActiveTest("ws");
    setIsRunning(true);
    addLog("info", "Starting Live WebSocket Streaming diagnostic test...");

    const customWsUrl = process.env.NEXT_PUBLIC_WS_URL;
    let wsUrl: string;
    if (customWsUrl) {
      wsUrl = customWsUrl;
    } else {
      const isHttps = typeof window !== "undefined" && window.location.protocol === "https:";
      const wsProto = isHttps ? "wss:" : "ws:";
      const host =
        typeof window !== "undefined" ? window.location.hostname || "localhost" : "localhost";
      const isLocalDev = host === "localhost" || host === "127.0.0.1";
      const portPart = isLocalDev
        ? ":4000"
        : window.location.port
          ? `:${window.location.port}`
          : "";
      wsUrl = `${wsProto}//${host}${portPart}/ws/live`;
    }

    addLog("info", `Connecting to WebSocket at ${wsUrl}`);
    const wsStart = performance.now();
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      const handshake = Math.round(performance.now() - wsStart);
      setMetrics((m) => ({ ...m, wsHandshakeMs: handshake }));
      addLog("success", "WebSocket connected successfully", `${handshake}ms`);

      ws.send(JSON.stringify({ type: "start", language: "en-US" }));
      addLog("info", "Sent session start command");

      // Stream simulated audio chunks to test roundtrip
      let count = 0;
      const interval = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          clearInterval(interval);
          return;
        }

        // Send 640 bytes (20ms) of 16kHz PCM audio
        const chunk = new Int16Array(320);
        for (let i = 0; i < chunk.length; i++) {
          chunk[i] = count > 10 && count < 80 ? Math.round(Math.sin(i / 10) * 12000) : 0;
        }
        ws.send(chunk.buffer);
        count++;

        if (count >= 100) {
          clearInterval(interval);
          // Send speech trigger
          ws.send(
            JSON.stringify({
              type: "speech",
              text: "Browser speech recognition diagnostic chunk",
              isFinal: true,
              start: 0.2,
              end: 2.0,
              speaker: 0,
            })
          );
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) {
              addLog("info", "Sending stop command to finalize live test...");
              ws.send(JSON.stringify({ type: "stop" }));
            }
          }, 800);
        }
      }, 20);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "partial") {
          const lat = Math.round(performance.now() - wsStart);
          setMetrics((m) => ({ ...m, firstPartialMs: lat }));
          addLog("success", `Partial speech turn received: "${msg.text}"`, `${lat}ms`);
        } else if (msg.type === "final") {
          const lat = Math.round(performance.now() - wsStart);
          setMetrics((m) => ({ ...m, finalTurnMs: lat }));
          addLog(
            "success",
            `Final speaker turn received: [Spk ${msg.turn?.speaker}] "${msg.turn?.text}"`,
            `${lat}ms`
          );
        } else if (msg.type === "saved") {
          addLog(
            "success",
            `Live session finalized & saved to PostgreSQL!`,
            `Job ID: ${msg.jobId}`
          );
          stopCurrentTest();
        }
      } catch {
        // Binary or non-JSON message
      }
    };

    ws.onerror = (err) => {
      addLog("error", "WebSocket error encountered", String(err));
      stopCurrentTest();
    };

    ws.onclose = () => {
      addLog("info", "WebSocket connection closed");
    };
  }

  function stopCurrentTest() {
    setIsRunning(false);
    setActiveTest("idle");

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    if (workletRef.current) {
      workletRef.current.disconnect();
      workletRef.current = null;
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    setMetrics((m) => ({ ...m, micRmsLevel: 0 }));
  }

  function handleCopyReport() {
    const report = [
      "# Transcribe Studio — Diagnostic Report",
      `Timestamp: ${new Date().toISOString()}`,
      `User Agent: ${navigator.userAgent}`,
      "",
      "## Pipeline Latency Metrics",
      `- API Health Latency: ${metrics.apiHealthLatencyMs !== null ? `${metrics.apiHealthLatencyMs}ms` : "N/A"}`,
      `- WebSocket Handshake: ${metrics.wsHandshakeMs !== null ? `${metrics.wsHandshakeMs}ms` : "N/A"}`,
      `- First Partial Latency: ${metrics.firstPartialMs !== null ? `${metrics.firstPartialMs}ms` : "N/A"}`,
      `- Final Turn Latency: ${metrics.finalTurnMs !== null ? `${metrics.finalTurnMs}ms` : "N/A"}`,
      `- Audio Packets Captured: ${metrics.audioPacketsSent}`,
      `- AudioWorklet Active: ${metrics.audioWorkletActive ? "Yes" : "No"}`,
      "",
      "## Execution Logs",
      ...logs.map(
        (l) =>
          `[${l.time}] [${l.level.toUpperCase()}] ${l.message} ${l.detail ? `(${l.detail})` : ""}`
      ),
    ].join("\n");

    navigator.clipboard.writeText(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Audio & Live Pipeline Diagnostics
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Test audio latency, WebSocket streaming, VAD speech boundaries, and document
                bottlenecks.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyReport}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-500" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{copied ? "Copied Report!" : "Copy Diagnostic Report"}</span>
            </button>
            <button
              onClick={checkApiHealth}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              title="Refresh API Health"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Metrics Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs mb-1">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>API Latency</span>
          </div>
          <p className="text-xl font-bold text-slate-900 dark:text-white">
            {metrics.apiHealthLatencyMs !== null ? `${metrics.apiHealthLatencyMs} ms` : "—"}
          </p>
          <span className="text-[10px] text-slate-400">Target: &lt; 200 ms</span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs mb-1">
            <Radio className="w-4 h-4 text-indigo-500" />
            <span>WS Handshake</span>
          </div>
          <p className="text-xl font-bold text-slate-900 dark:text-white">
            {metrics.wsHandshakeMs !== null ? `${metrics.wsHandshakeMs} ms` : "—"}
          </p>
          <span className="text-[10px] text-slate-400">Target: &lt; 100 ms</span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs mb-1">
            <Zap className="w-4 h-4 text-amber-500" />
            <span>Partial Latency</span>
          </div>
          <p className="text-xl font-bold text-slate-900 dark:text-white">
            {metrics.firstPartialMs !== null ? `${metrics.firstPartialMs} ms` : "—"}
          </p>
          <span className="text-[10px] text-slate-400">Target: &lt; 1200 ms</span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs mb-1">
            <Clock className="w-4 h-4 text-blue-500" />
            <span>Final Turn Latency</span>
          </div>
          <p className="text-xl font-bold text-slate-900 dark:text-white">
            {metrics.finalTurnMs !== null ? `${metrics.finalTurnMs} ms` : "—"}
          </p>
          <span className="text-[10px] text-slate-400">Target: &lt; 2500 ms</span>
        </div>
      </div>

      {/* Action Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Run Diagnostic Scenarios
        </h3>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={activeTest === "mic" ? stopCurrentTest : runMicTest}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-xs transition-all ${
              activeTest === "mic"
                ? "bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-500/20"
                : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20"
            }`}
          >
            {activeTest === "mic" ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{activeTest === "mic" ? "Stop Microphone Test" : "Test Mic & AudioWorklet"}</span>
          </button>

          <button
            onClick={activeTest === "ws" ? stopCurrentTest : runWebSocketStreamTest}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-xs transition-all ${
              activeTest === "ws"
                ? "bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-500/20"
                : "bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white"
            }`}
          >
            {activeTest === "ws" ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>
              {activeTest === "ws" ? "Stop Streaming Test" : "Test Live WebSocket Stream"}
            </span>
          </button>
        </div>

        {/* Live Audio Level VU Meter */}
        {activeTest === "mic" && (
          <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl space-y-2 border border-slate-100 dark:border-slate-800">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Live Microphone Input Level:
              </span>
              <span className="font-mono text-indigo-600 dark:text-indigo-400 font-bold">
                {metrics.micRmsLevel}%
              </span>
            </div>
            <div className="w-full h-3 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-75 rounded-full ${
                  metrics.micRmsLevel > 70
                    ? "bg-rose-500"
                    : metrics.micRmsLevel > 30
                      ? "bg-emerald-500"
                      : "bg-indigo-500"
                }`}
                style={{ width: `${Math.max(2, metrics.micRmsLevel)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Real-Time Diagnostic Event Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Real-Time Diagnostic Logs
          </h3>
          <span className="text-xs text-slate-400">{logs.length} events logged</span>
        </div>

        <div className="space-y-2 max-h-72 overflow-y-auto font-mono text-xs p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-100 dark:border-slate-900">
          {logs.length === 0 ? (
            <p className="text-slate-400 italic">
              No events yet. Click one of the test buttons above to start.
            </p>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="flex items-start gap-2.5 leading-relaxed">
                <span className="text-slate-400 text-[10px] shrink-0 pt-0.5">{log.time}</span>
                {log.level === "success" && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                )}
                {log.level === "error" && (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                )}
                {log.level === "warn" && (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                )}
                {log.level === "info" && (
                  <Activity className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                )}
                <span
                  className={
                    log.level === "error"
                      ? "text-rose-600 dark:text-rose-400"
                      : log.level === "warn"
                        ? "text-amber-600 dark:text-amber-400"
                        : log.level === "success"
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-slate-700 dark:text-slate-300"
                  }
                >
                  {log.message}
                  {log.detail && (
                    <span className="ml-2 text-slate-400 font-normal">({log.detail})</span>
                  )}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
