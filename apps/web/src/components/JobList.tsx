"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  Loader2,
  CheckCircle,
  XCircle,
  Trash2,
  FileAudio,
  Eye,
  RefreshCw,
} from "lucide-react";
import type { Job } from "@transcribe/shared";
import { fetchJobs, deleteJob } from "../lib/api";

interface JobListProps {
  onSelectJob: (job: Job) => void;
  selectedJobId?: string | null;
}

export function JobList({ onSelectJob, selectedJobId }: JobListProps) {
  const queryClient = useQueryClient();

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["jobs"],
    queryFn: fetchJobs,
    // Auto-poll every 2.5s only while a job is queued or processing; stay quiet when idle so Neon can scale to zero
    refetchInterval: (query) => {
      const jobs = query.state.data?.jobs ?? [];
      const hasActive = jobs.some((j) => j.status === "queued" || j.status === "processing");
      return hasActive ? 2500 : false;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteJob,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["jobs"] });
    },
  });

  const jobs = data?.jobs ?? [];

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 space-y-3 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <p className="text-sm">Loading jobs...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-sm text-rose-600 bg-rose-50 dark:bg-rose-950/30 rounded-xl border border-rose-200 dark:border-rose-900">
        <p className="font-semibold">Could not load jobs</p>
        <p className="text-xs mt-1 text-slate-500">{String(error)}</p>
        <button
          onClick={() => refetch()}
          className="mt-3 px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-medium hover:bg-rose-700"
        >
          Try Again
        </button>
      </div>
    );
  }

  if (jobs.length === 0) {
    return (
      <div className="text-center p-12 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-white/50 dark:bg-slate-900/50">
        <FileAudio className="w-10 h-10 text-slate-400 mx-auto mb-2" />
        <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          No transcription jobs yet
        </h4>
        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
          Upload an audio or video file above to generate your first speaker-labelled transcript.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
          Recent Jobs ({jobs.length})
        </h3>
        <button
          onClick={() => refetch()}
          title="Refresh jobs"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="grid gap-2.5">
        {jobs.map((job) => {
          const isSelected = selectedJobId === job.id;

          return (
            <div
              key={job.id}
              className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                isSelected
                  ? "border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30 ring-1 ring-indigo-500/50 shadow-sm"
                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-700/60 flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300">
                  <FileAudio className="w-5 h-5" />
                </div>

                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate max-w-xs sm:max-w-md">
                    {job.originalFilename}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                    <span>
                      {new Date(job.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {job.duration != null && (
                      <>
                        <span>•</span>
                        <span>{Math.round(job.duration)}s</span>
                      </>
                    )}
                    {job.language && (
                      <>
                        <span>•</span>
                        <span className="uppercase text-[10px] bg-slate-100 dark:bg-slate-700 px-1.5 py-0.2 rounded font-mono">
                          {job.language}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Status Badge */}
                {job.status === "queued" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                    <Clock className="w-3 h-3 animate-pulse" />
                    <span>Queued</span>
                  </span>
                )}

                {job.status === "processing" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    <Loader2 className="w-3 h-3 animate-spin text-blue-600 dark:text-blue-400" />
                    <span>Processing</span>
                  </span>
                )}

                {job.status === "done" && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <CheckCircle className="w-3 h-3" />
                    <span>Ready</span>
                  </span>
                )}

                {job.status === "failed" && (
                  <span
                    title={job.error || "Processing failed"}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 cursor-help"
                  >
                    <XCircle className="w-3 h-3" />
                    <span>Failed</span>
                  </span>
                )}

                {/* View Transcript Button */}
                {job.status === "done" && (
                  <button
                    onClick={() => onSelectJob(job)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View</span>
                  </button>
                )}

                {/* Delete Button */}
                <button
                  onClick={() => {
                    if (confirm(`Delete "${job.originalFilename}"?`)) {
                      deleteMutation.mutate(job.id);
                    }
                  }}
                  title="Delete job and audio"
                  className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
