"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Mic,
  MicOff,
  Radio,
  Sparkles,
  AlertTriangle,
  ExternalLink,
  Volume2,
  Clock,
  User,
  CheckCircle2,
} from "lucide-react";
import type { Turn, Job, LiveServerMessage } from "@transcribe/shared";

interface LiveTranscriptionProps {
  onSessionSaved?: (job: Job) => void;
}

const SPEAKER_THEMES = [
  {
    badge:
      "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
    avatar: "bg-indigo-600 text-white",
    card: "border-indigo-500/40 bg-indigo-50/20 dark:bg-indigo-950/10",
  },
  {
    badge:
      "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
    avatar: "bg-emerald-600 text-white",
    card: "border-emerald-500/40 bg-emerald-50/20 dark:bg-emerald-950/10",
  },
  {
    badge:
      "bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
    avatar: "bg-amber-600 text-white",
    card: "border-amber-500/40 bg-amber-50/20 dark:bg-amber-950/10",
  },
  {
    badge:
      "bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800",
    avatar: "bg-purple-600 text-white",
    card: "border-purple-500/40 bg-purple-50/20 dark:bg-purple-950/10",
  },
];

export function LiveTranscription({ onSessionSaved }: LiveTranscriptionProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [language, setLanguage] = useState("en-US");
  const [micError, setMicError] = useState<string | null>(null);

  // Live stream state
  const [finalizedTurns, setFinalizedTurns] = useState<Turn[]>([]);
  const [partialTurn, setPartialTurn] = useState<{
    speaker: number;
    text: string;
    start: number;
    end: number;
  } | null>(null);
  const [savedJob, setSavedJob] = useState<Job | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  // Clean up resources on unmount
  useEffect(() => {
    return () => {
      stopRecording();
    };
  }, []);

  // Format seconds to mm:ss
  function formatDuration(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // Stop real-time SpeechRecognition
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
      recognitionRef.current = null;
    }

    // Stop WebSocket audio streaming
    if (socketRef.current) {
      if (socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({ type: "stop" }));
      }
    }

    // Stop microphone stream
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    // Close AudioContext
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    workletNodeRef.current = null;
    setIsRecording(false);
    setAudioLevel(0);
  }, []);

  async function startRecording() {
    setMicError(null);
    setSavedJob(null);
    setFinalizedTurns([]);
    setPartialTurn(null);
    setSessionSeconds(0);

    // 1. Check for Secure Context / localhost requirement
    if (
      typeof window !== "undefined" &&
      !window.isSecureContext &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1"
    ) {
      setMicError("Microphone capture requires a secure context (HTTPS) or running on localhost.");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError("Your browser does not support audio capture via MediaDevices.");
      return;
    }

    try {
      // 2. Request microphone stream
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      mediaStreamRef.current = stream;

      // 3. Setup AudioContext and AudioWorklet
      const audioContext = new (
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )();
      audioContextRef.current = audioContext;

      await audioContext.audioWorklet.addModule("/audio-processor.js");

      const sourceNode = audioContext.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(audioContext, "pcm16-audio-processor");
      workletNodeRef.current = workletNode;

      // Connect source to worklet (do NOT connect worklet to destination to avoid feedback)
      sourceNode.connect(workletNode);

      // 4. Setup WebSocket connection to API (supports HTTPS/WSS and NEXT_PUBLIC_WS_URL)
      let wsUrl: string;
      const customWsUrl = process.env.NEXT_PUBLIC_WS_URL;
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
      const ws = new WebSocket(wsUrl);
      socketRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: "start", language }));
        setIsRecording(true);

        // Start elapsed timer
        timerRef.current = setInterval(() => {
          setSessionSeconds((prev) => prev + 1);
        }, 1000);

        // 5. Start browser native SpeechRecognition to transcribe user's actual voice
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const SpeechRecognitionClass =
          typeof window !== "undefined"
            ? (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any })
                .SpeechRecognition ||
              (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any })
                .webkitSpeechRecognition
            : null;

        if (SpeechRecognitionClass) {
          try {
            const recognition = new SpeechRecognitionClass();
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.lang = language || "en-US";
            recognition.maxAlternatives = 1;

            // Track session start time for accurate timestamps
            const sessionStartTime = Date.now();

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            recognition.onresult = (event: any) => {
              for (let i = event.resultIndex; i < event.results.length; i++) {
                const res = event.results[i];
                const spokenText = res[0].transcript;
                const isFinal = res.isFinal;
                const elapsedSec = (Date.now() - sessionStartTime) / 1000;
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: "speech",
                      text: spokenText,
                      isFinal,
                      start: Math.max(0, elapsedSec - (isFinal ? 3 : 1)),
                      end: elapsedSec,
                    })
                  );
                }
              }
            };

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            recognition.onerror = (e: any) => {
              // "no-speech" and "aborted" are recoverable — recognition auto-restarts via onend
              if (e.error !== "no-speech" && e.error !== "aborted") {
                console.warn("[LiveTranscription] Native speech error:", e.error);
              }
            };

            // Chrome kills SpeechRecognition after ~60s of continuous mode.
            // Auto-restart it if the session is still active.
            recognition.onend = () => {
              if (recognitionRef.current === recognition && ws.readyState === WebSocket.OPEN) {
                try {
                  recognition.start();
                } catch {
                  // Already started or session closed
                }
              }
            };

            recognition.start();
            recognitionRef.current = recognition;
          } catch (recErr) {
            console.warn("[LiveTranscription] Could not initialize native speech:", recErr);
          }
        }
      };

      // Worklet sends downsampled 16kHz PCM chunks
      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        const buffer = event.data;
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(buffer);
        }

        // Calculate simple volume level for visualizer
        const int16Array = new Int16Array(buffer);
        let sum = 0;
        for (let i = 0; i < int16Array.length; i += 16) {
          sum += Math.abs(int16Array[i]);
        }
        const avg = sum / (int16Array.length / 16);
        setAudioLevel(Math.min(100, Math.round((avg / 32767) * 200)));
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        try {
          const msg = JSON.parse(event.data) as LiveServerMessage;
          if (msg.type === "partial") {
            setPartialTurn({
              speaker: msg.speaker,
              text: msg.text,
              start: msg.start,
              end: msg.end,
            });
          } else if (msg.type === "final") {
            setFinalizedTurns((prev) => [...prev, msg.turn]);
            setPartialTurn(null);
          } else if (msg.type === "saved") {
            const completedJob: Job = {
              id: msg.jobId,
              status: "done",
              originalFilename: `${msg.transcript.title}.wav`,
              mimeType: "audio/wav",
              duration: sessionSeconds,
              language,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            setSavedJob(completedJob);
            stopRecording();
          } else if (msg.type === "error") {
            setMicError(`Server error: ${msg.error}`);
            stopRecording();
          }
        } catch {
          // Ignore parse errors on raw messages
        }
      };

      ws.onerror = () => {
        setMicError(
          "WebSocket connection to live transcription server failed. Is the API running?"
        );
        stopRecording();
      };

      ws.onclose = () => {
        setIsRecording(false);
      };
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      if (errorMsg.includes("Permission denied") || errorMsg.includes("NotAllowedError")) {
        setMicError(
          "Microphone permission was denied. Please allow microphone access in your browser address bar and try again."
        );
      } else {
        setMicError(`Unable to start microphone capture: ${errorMsg}`);
      }
      stopRecording();
    }
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Radio className="w-5 h-5 text-indigo-500 animate-pulse" />
              Live Microphone Transcription
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              AudioWorklet 16kHz
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Capture speech in real-time, view live streaming diarization, and save sessions into the
            Transcript Studio.
          </p>
        </div>

        {/* Action Button & Language selector */}
        <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            disabled={isRecording}
            className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
          >
            <option value="en-US">English (US)</option>
            <option value="es-ES">Spanish (ES)</option>
            <option value="fr-FR">French (FR)</option>
            <option value="de-DE">German (DE)</option>
            <option value="hi-IN">Hindi (IN)</option>
          </select>

          {isRecording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-md transition-all hover:scale-105"
            >
              <MicOff className="w-4 h-4" />
              <span>Stop & Save ({formatDuration(sessionSeconds)})</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md transition-all hover:scale-105"
            >
              <Mic className="w-4 h-4" />
              <span>Start Live Recording</span>
            </button>
          )}
        </div>
      </div>

      {/* Permission or Connection Error Banner */}
      {micError && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-2xl flex items-start gap-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Microphone Capture Notice</p>
            <p>{micError}</p>
            <p className="text-[11px] text-slate-400">
              Note: Browsers restrict microphone access to <code>localhost</code> or HTTPS. Check
              your browser permissions by clicking the padlock icon in the URL address bar.
            </p>
          </div>
        </div>
      )}

      {/* Active Recording Visualizer Banner */}
      {isRecording && (
        <div className="p-4 bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 rounded-2xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500"></span>
            </span>
            <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
              Live Stream Active • Capturing at 16,000 Hz Mono PCM
            </span>
          </div>

          {/* Real-time Audio Level Meter */}
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-indigo-500" />
            <div className="w-28 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-75"
                style={{ width: `${audioLevel}%` }}
              />
            </div>
            <span className="font-mono text-xs text-slate-500">
              {formatDuration(sessionSeconds)}
            </span>
          </div>
        </div>
      )}

      {/* Successfully Saved Notification */}
      {savedJob && (
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <div>
              <p className="font-semibold">Live Session Saved Successfully!</p>
              <p className="text-[11px] text-slate-400">
                Created job <code>{savedJob.id}</code> with {finalizedTurns.length} turns.
              </p>
            </div>
          </div>

          {onSessionSaved && (
            <button
              type="button"
              onClick={() => onSessionSaved(savedJob)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold shadow-sm transition-all"
            >
              <span>Open in Transcript Studio</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Live Stream Turns Display */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          Real-time Dialogue Stream
        </h3>

        {finalizedTurns.length === 0 && !partialTurn && !isRecording && (
          <div className="p-12 text-center text-slate-400 bg-white dark:bg-slate-800/50 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
            <Mic className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-medium">No active microphone stream</p>
            <p className="text-xs text-slate-400 mt-1">
              Click &quot;Start Live Recording&quot; above to capture speech and see turns stream
              live.
            </p>
          </div>
        )}

        {/* Finalized turns */}
        {finalizedTurns.map((turn, idx) => {
          const theme = SPEAKER_THEMES[turn.speaker % SPEAKER_THEMES.length];
          return (
            <div
              key={idx}
              className={`p-4 rounded-2xl border bg-white dark:bg-slate-800 shadow-sm transition-all ${theme.card}`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[11px] ${theme.avatar}`}
                  >
                    {turn.speaker + 1}
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-full border ${theme.badge}`}
                  >
                    Speaker {turn.speaker + 1}
                  </span>
                </div>

                <div className="flex items-center gap-1 font-mono text-[11px] text-slate-400">
                  <Clock className="w-3 h-3" />
                  <span>
                    {turn.start.toFixed(1)}s - {turn.end.toFixed(1)}s
                  </span>
                </div>
              </div>

              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed pl-8">
                {turn.text}
              </p>
            </div>
          );
        })}

        {/* Live streaming partial turn */}
        {partialTurn && (
          <div className="p-4 rounded-2xl border border-indigo-400/50 bg-indigo-50/30 dark:bg-indigo-950/20 shadow-sm animate-pulse">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-indigo-500 text-white flex items-center justify-center font-bold text-[11px]">
                  {partialTurn.speaker + 1}
                </div>
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300">
                  Speaker {partialTurn.speaker + 1} (Speaking...)
                </span>
              </div>

              <span className="text-[11px] font-mono text-indigo-500">Live</span>
            </div>

            <p className="text-sm text-indigo-950 dark:text-indigo-100 italic leading-relaxed pl-8">
              {partialTurn.text}
              <span className="inline-block w-1.5 h-3.5 bg-indigo-600 ml-1 animate-ping" />
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
