"use client";

import React, { useState, useRef } from "react";
import { UploadCloud, FileAudio, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import type { Job } from "@transcribe/shared";
import { uploadJob } from "../lib/api";

const LANGUAGES = [
  { code: "en-US", label: "English (US)" },
  { code: "auto", label: "Auto-detect Language" },
  { code: "es-ES", label: "Spanish (Spain)" },
  { code: "fr-FR", label: "French" },
  { code: "de-DE", label: "German" },
  { code: "ja-JP", label: "Japanese" },
  { code: "hi-IN", label: "Hindi" },
];

interface UploadDropzoneProps {
  onUploadSuccess: (job: Job) => void;
  isDbOffline?: boolean;
  onViewSample?: () => void;
}

export function UploadDropzone({
  onUploadSuccess,
  isDbOffline = false,
  onViewSample,
}: UploadDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDuration, setFileDuration] = useState<number | undefined>(undefined);
  const [language, setLanguage] = useState("en-US");
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFileSelected(file: File) {
    setError(null);
    setFileDuration(undefined);
    // 50MB check
    if (file.size > 50 * 1024 * 1024) {
      setError(
        `File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum limit is 50 MB.`
      );
      return;
    }
    setSelectedFile(file);

    // Read exact duration from browser audio decoder
    try {
      const audio = new Audio();
      const objUrl = URL.createObjectURL(file);
      audio.src = objUrl;
      audio.onloadedmetadata = () => {
        if (audio.duration && !Number.isNaN(audio.duration) && audio.duration > 0) {
          setFileDuration(Math.round(audio.duration * 100) / 100);
        }
        URL.revokeObjectURL(objUrl);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(objUrl);
      };
    } catch {
      // Ignored for non-standard formats
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  }

  async function handleStartUpload() {
    if (!selectedFile) return;

    setIsUploading(true);
    setProgress(0);
    setError(null);

    try {
      const job = await uploadJob(
        selectedFile,
        language,
        (percent) => {
          setProgress(percent);
        },
        fileDuration
      );
      setSelectedFile(null);
      setFileDuration(undefined);
      onUploadSuccess(job);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="w-full max-w-2xl mx-auto space-y-4">
      {/* Database Offline Notice */}
      {isDbOffline && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-bold">Database Offline</p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                New uploads require a connected Neon PostgreSQL database. Verify{" "}
                <code className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-[10px] font-mono font-semibold">
                  DATABASE_URL
                </code>{" "}
                in{" "}
                <code className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-[10px] font-mono font-semibold">
                  apps/api/.env
                </code>{" "}
                and your Neon project connectivity to enable uploads.
              </p>
            </div>
          </div>
          {onViewSample && (
            <button
              type="button"
              onClick={onViewSample}
              className="shrink-0 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all"
            >
              Open Sample Dialogue
            </button>
          )}
        </div>
      )}

      {/* Drag & Drop Card */}
      <div
        onDragOver={(e) => {
          if (isDbOffline) return;
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          if (isDbOffline) return;
          handleDrop(e);
        }}
        onClick={() => !isUploading && !isDbOffline && fileInputRef.current?.click()}
        className={`relative rounded-2xl border-2 border-dashed p-8 transition-all duration-200 text-center ${
          isDbOffline
            ? "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 opacity-70 cursor-not-allowed"
            : isDragging
              ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/20 scale-[1.01] cursor-pointer"
              : "border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-800/50 hover:border-indigo-400 hover:bg-slate-50/80 dark:hover:bg-slate-800/80 cursor-pointer"
        } shadow-sm backdrop-blur`}
      >
        <input
          ref={fileInputRef}
          type="file"
          disabled={isDbOffline}
          accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.flac,.mp4,.webm,.mov"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0]) {
              handleFileSelected(e.target.files[0]);
            }
          }}
        />

        <div className="flex flex-col items-center justify-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-inner">
            <UploadCloud className="w-7 h-7" />
          </div>

          <div>
            <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
              Drag & drop audio or video here
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Supports WAV, MP3, M4A, FLAC, OGG, MP4, WebM (up to 50 MB)
            </p>
          </div>

          {selectedFile && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/80 text-xs font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 mt-2">
              <FileAudio className="w-4 h-4" />
              <span className="truncate max-w-xs">{selectedFile.name}</span>
              <span className="text-slate-400">
                ({(selectedFile.size / (1024 * 1024)).toFixed(1)} MB)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Language Selector & Action Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
            Spoken Language:
          </label>
          <select
            value={language}
            disabled={isUploading}
            onChange={(e) => setLanguage(e.target.value)}
            className="text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={!selectedFile || isUploading || isDbOffline}
          onClick={handleStartUpload}
          className="inline-flex items-center justify-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {isUploading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Uploading ({progress}%)...</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>Start Transcription</span>
            </>
          )}
        </button>
      </div>

      {/* Progress Bar */}
      {isUploading && (
        <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
          <div
            className="bg-indigo-600 h-full transition-all duration-300 rounded-full"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
