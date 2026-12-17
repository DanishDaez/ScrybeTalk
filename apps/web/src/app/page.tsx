"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Sparkles,
  ListFilter,
  FileAudio,
  Radio,
  AudioWaveform,
  CheckCircle,
  AlertTriangle,
  Mic,
  Bot,
  Activity,
} from "lucide-react";
import type { Job } from "@transcribe/shared";
import { fetchHealth, fetchJob } from "../lib/api";
import { UploadDropzone } from "../components/UploadDropzone";
import { JobList } from "../components/JobList";
import { TranscriptViewer } from "../components/TranscriptViewer";
import { LiveTranscription } from "../components/LiveTranscription";
import { AgentChatView } from "../components/AgentChatView";
import { DiagnosticsView } from "../components/DiagnosticsView";

type TabType = "upload" | "jobs" | "viewer" | "sample" | "live" | "agent" | "diagnostics";

export default function Home() {
  const [activeTab, setActiveTab] = useState<TabType>("upload");
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);

  // Check API & database health on mount/focus without idle polling so Neon can scale to zero
  const { data: health, isError: isApiOffline } = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    refetchInterval: false,
    staleTime: 60_000,
  });

  function handleUploadSuccess(job: Job) {
    setSelectedJob(job);
    setActiveTab("jobs");
  }

  function handleSelectJob(job: Job) {
    setSelectedJob(job);
    setActiveTab("viewer");
  }

  async function handleOpenJobAndSeek(jobId: string, _timestamp: number) {
    if (jobId === "sample") {
      setActiveTab("sample");
      return;
    }

    try {
      const job = await fetchJob(jobId);
      if (job) {
        setSelectedJob(job);
        setActiveTab("viewer");
      }
    } catch {
      setActiveTab("sample");
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-slate-50 to-slate-100/60 dark:from-slate-950 dark:to-slate-900">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
              <AudioWaveform className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300 bg-clip-text text-transparent">
                Transcribe Studio
              </h1>
              <p className="text-[10px] text-slate-400 font-medium">
                Speaker Diarization & Speech-to-Text
              </p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl text-xs font-semibold">
            <button
              onClick={() => setActiveTab("upload")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                activeTab === "upload"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Upload</span>
            </button>

            <button
              onClick={() => setActiveTab("jobs")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                activeTab === "jobs"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>Jobs</span>
            </button>

            {selectedJob && (
              <button
                onClick={() => setActiveTab("viewer")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                  activeTab === "viewer"
                    ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <FileAudio className="w-3.5 h-3.5" />
                <span className="truncate max-w-[100px]">{selectedJob.originalFilename}</span>
              </button>
            )}

            <button
              onClick={() => setActiveTab("sample")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                activeTab === "sample"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Sample</span>
            </button>

            <button
              onClick={() => setActiveTab("live")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                activeTab === "live"
                  ? "bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Mic className="w-3.5 h-3.5 text-rose-500" />
              <span>Live Mic</span>
            </button>

            <button
              onClick={() => setActiveTab("agent")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                activeTab === "agent"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Bot className="w-3.5 h-3.5 text-indigo-500" />
              <span>AI Agent</span>
            </button>

            <button
              onClick={() => setActiveTab("diagnostics")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                activeTab === "diagnostics"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              <span>Diagnostics</span>
            </button>
          </nav>

          {/* Backend Health Badge */}
          <div className="hidden sm:flex items-center gap-1.5 text-xs">
            {isApiOffline ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 font-medium">
                <AlertTriangle className="w-3 h-3" />
                <span>API Offline (Port 4000)</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900 font-medium">
                <CheckCircle className="w-3 h-3" />
                <span>API Connected</span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {/* TAB 1: UPLOAD */}
        {activeTab === "upload" && (
          <div className="space-y-8 animate-fadeIn">
            <div className="text-center max-w-xl mx-auto space-y-2">
              <h2 className="text-2xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                Transcribe Audio & Video
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Upload your recording to detect speakers, generate word-accurate timestamps, and
                export professional subtitles.
              </p>
            </div>

            <UploadDropzone
              onUploadSuccess={handleUploadSuccess}
              isDbOffline={health?.database === false}
              onViewSample={() => setActiveTab("sample")}
            />

            <div className="pt-6 border-t border-slate-200 dark:border-slate-800">
              <JobList onSelectJob={handleSelectJob} selectedJobId={selectedJob?.id} />
            </div>
          </div>
        )}

        {/* TAB 2: JOBS DASHBOARD */}
        {activeTab === "jobs" && (
          <div className="space-y-6 animate-fadeIn">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  Transcription Jobs
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Track progress, view transcripts, and manage uploaded audio files.
                </p>
              </div>

              <button
                onClick={() => setActiveTab("upload")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-all"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>New Upload</span>
              </button>
            </div>

            <JobList onSelectJob={handleSelectJob} selectedJobId={selectedJob?.id} />
          </div>
        )}

        {/* TAB 3: TRANSCRIPT VIEWER */}
        {activeTab === "viewer" && selectedJob && (
          <div className="animate-fadeIn">
            <TranscriptViewer job={selectedJob} />
          </div>
        )}

        {/* TAB 4: SAMPLE DIALOGUE (PHASE 1 VIEWER) */}
        {activeTab === "sample" && (
          <div className="animate-fadeIn">
            <TranscriptViewer
              job={{
                id: "sample",
                status: "done",
                originalFilename: "clip1.wav (AI in Healthcare Sample)",
                mimeType: "audio/wav",
                duration: 101.5,
                language: "en-US",
                createdAt: new Date().toISOString(),
              }}
              customAudioUrl="http://localhost:4000/api/audio/sample"
            />
          </div>
        )}

        {/* TAB 5: LIVE MICROPHONE TRANSCRIPTION */}
        {activeTab === "live" && (
          <div className="animate-fadeIn">
            <LiveTranscription onSessionSaved={handleSelectJob} />
          </div>
        )}

        {/* TAB 6: CROSS-TRANSCRIPT AI AGENT (PHASE 8) */}
        {activeTab === "agent" && (
          <div className="animate-fadeIn">
            <AgentChatView onOpenJobAndSeek={handleOpenJobAndSeek} />
          </div>
        )}

        {/* TAB 7: PIPELINE & LIVE DIAGNOSTICS */}
        {activeTab === "diagnostics" && (
          <div className="animate-fadeIn">
            <DiagnosticsView />
          </div>
        )}
      </main>
    </div>
  );
}
