"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  Loader2,
  Clock,
  CheckCircle2,
  ListTodo,
  HelpCircle,
  Lightbulb,
  RotateCcw,
  User,
  AlertTriangle,
} from "lucide-react";
import type { TranscriptAnalysis } from "@transcribe/shared";
import { fetchJobInsights, regenerateJobInsights } from "../lib/api";

interface TranscriptInsightsViewProps {
  jobId: string;
  onSeek: (seconds: number) => void;
  speakerMap?: Record<number, string>;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function TranscriptInsightsView({
  jobId,
  onSeek,
  speakerMap = {},
}: TranscriptInsightsViewProps) {
  const queryClient = useQueryClient();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["insights", jobId],
    queryFn: () => fetchJobInsights(jobId),
    staleTime: 600000,
  });

  const regenMutation = useMutation({
    mutationFn: () => regenerateJobInsights(jobId),
    onSuccess: (newData) => {
      queryClient.setQueryData(["insights", jobId], newData);
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 space-y-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Generating Structured Insights...
        </p>
        <p className="text-xs text-slate-400">
          Extracting overview, speaker key points, decisions, and action items with audio citations.
        </p>
      </div>
    );
  }

  if (isError || !data?.analysis) {
    return (
      <div className="p-8 text-center bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 rounded-2xl space-y-3">
        <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
        <p className="text-sm font-bold text-rose-700 dark:text-rose-400">
          Failed to generate insights
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {error instanceof Error ? error.message : "An unexpected error occurred."}
        </p>
        <button
          onClick={() => regenMutation.mutate()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Retry Analysis</span>
        </button>
      </div>
    );
  }

  const analysis: TranscriptAnalysis = data.analysis;

  return (
    <div className="space-y-6">
      {/* 1. Executive Overview */}
      <div className="p-5 bg-gradient-to-br from-indigo-500/10 via-violet-500/5 to-slate-50 dark:to-slate-900 rounded-2xl border border-indigo-200/60 dark:border-indigo-900/40 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-2.5">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-indigo-600 text-white shadow-sm">
              <Sparkles className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Executive Overview</h3>
          </div>

          <button
            onClick={() => regenMutation.mutate()}
            disabled={regenMutation.isPending}
            className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            title="Re-run analysis"
          >
            <RotateCcw className={`w-3 h-3 ${regenMutation.isPending ? "animate-spin" : ""}`} />
            <span>Regenerate</span>
          </button>
        </div>
        <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          {analysis.overview}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 2. Key Topics */}
        <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <Lightbulb className="w-4 h-4 text-amber-500" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Key Topics ({analysis.topics.length})
            </h4>
          </div>

          <div className="space-y-2.5">
            {analysis.topics.map((t, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 space-y-1 hover:border-indigo-300 transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {t.title}
                  </span>
                  <button
                    onClick={() => onSeek(t.timestamp)}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-600 hover:text-white transition-all shadow-xs"
                    title={`Jump audio to ${formatTime(t.timestamp)}`}
                  >
                    <Clock className="w-2.5 h-2.5" />
                    <span>▶ {formatTime(t.timestamp)}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                  {t.summary}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* 3. Decisions & Actions */}
        <div className="space-y-4">
          {/* Decisions */}
          <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Decisions ({analysis.decisions.length})
              </h4>
            </div>

            <div className="space-y-2">
              {analysis.decisions.map((d, idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40"
                >
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                    {d.decision}
                  </p>
                  <button
                    onClick={() => onSeek(d.timestamp)}
                    className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-600 hover:text-white transition-all"
                  >
                    <span>▶ {formatTime(d.timestamp)}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Action Items */}
          <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <ListTodo className="w-4 h-4 text-violet-500" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Action Items ({analysis.actionItems.length})
              </h4>
            </div>

            <div className="space-y-2">
              {analysis.actionItems.map((a, idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-violet-50/40 dark:bg-violet-950/20 border border-violet-100 dark:border-violet-900/40"
                >
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                      {a.item}
                    </p>
                    {a.assignee && (
                      <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold bg-violet-100 dark:bg-violet-900/60 text-violet-700 dark:text-violet-300">
                        Assignee: {a.assignee}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => onSeek(a.timestamp)}
                    className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 border border-violet-300 dark:border-violet-800 hover:bg-violet-600 hover:text-white transition-all"
                  >
                    <span>▶ {formatTime(a.timestamp)}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Per-Speaker Key Points */}
      <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <User className="w-4 h-4 text-indigo-500" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Per-Speaker Key Points
          </h4>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {analysis.speakerKeyPoints.map((sp, idx) => {
            const displayName =
              speakerMap[sp.speaker] || sp.speakerName || `Speaker ${sp.speaker + 1}`;

            return (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-[10px] font-extrabold">
                    {sp.speaker + 1}
                  </div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                    {displayName}
                  </span>
                </div>

                <ul className="space-y-2">
                  {sp.points.map((pt, pIdx) => (
                    <li key={pIdx} className="space-y-1">
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        • {pt.point}
                      </p>
                      <button
                        onClick={() => onSeek(pt.timestamp)}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        <Clock className="w-2.5 h-2.5" />
                        <span>Citation: {formatTime(pt.timestamp)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. Open Questions */}
      {analysis.openQuestions.length > 0 && (
        <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <HelpCircle className="w-4 h-4 text-amber-500" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Open Questions & Follow-Ups ({analysis.openQuestions.length})
            </h4>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {analysis.openQuestions.map((q, idx) => (
              <div
                key={idx}
                className="flex items-start justify-between gap-2 p-3 rounded-xl bg-amber-50/30 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/40"
              >
                <div>
                  <p className="text-[11px] text-slate-800 dark:text-slate-200 font-medium">
                    "{q.question}"
                  </p>
                  {q.askedBy && (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                      Raised by: {q.askedBy}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => onSeek(q.timestamp)}
                  className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800 hover:bg-amber-600 hover:text-white transition-all"
                >
                  <span>▶ {formatTime(q.timestamp)}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
