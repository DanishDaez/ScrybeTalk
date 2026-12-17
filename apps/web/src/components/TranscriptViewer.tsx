"use client";

import React, { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Play,
  Pause,
  RotateCcw,
  Search,
  User,
  Clock,
  Sparkles,
  Loader2,
  AlertCircle,
  Languages,
  Globe,
  FileText,
  ArrowDownToLine,
} from "lucide-react";
import type { Turn, Job } from "@transcribe/shared";
import {
  fetchTranscript,
  getAudioUrl,
  fetchLanguages,
  translateJob,
  fetchTranslations,
} from "../lib/api";
import { ExportMenu } from "./ExportMenu";
import { PlaybackSpeedControl } from "./PlaybackSpeedControl";
import { TranscriptInsightsView } from "./TranscriptInsightsView";

function renderHighlightedText(text: string, query: string) {
  if (!query.trim()) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark
            key={i}
            className="bg-amber-200 dark:bg-amber-500/30 text-amber-900 dark:text-amber-100 px-0.5 rounded font-medium"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

const SPEAKER_THEMES = [
  {
    badge:
      "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
    avatar: "bg-indigo-600 text-white",
    activeCard: "border-indigo-500 bg-indigo-50/30 dark:bg-indigo-950/20 shadow-sm",
  },
  {
    badge:
      "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
    avatar: "bg-emerald-600 text-white",
    activeCard: "border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20 shadow-sm",
  },
  {
    badge:
      "bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
    avatar: "bg-amber-600 text-white",
    activeCard: "border-amber-500 bg-amber-50/30 dark:bg-amber-950/20 shadow-sm",
  },
  {
    badge:
      "bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800",
    avatar: "bg-purple-600 text-white",
    activeCard: "border-purple-500 bg-purple-50/30 dark:bg-purple-950/20 shadow-sm",
  },
];

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

interface TranscriptViewerProps {
  job: Job;
  customAudioUrl?: string;
}

export function TranscriptViewer({ job, customAudioUrl }: TranscriptViewerProps) {
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [mediaDuration, setMediaDuration] = useState<number>(0);
  const [speed, setSpeed] = useState(1.0);
  const [searchQuery, setSearchQuery] = useState("");
  const [speakerMap, setSpeakerMap] = useState<Record<number, string>>({});
  const [editingSpeaker, setEditingSpeaker] = useState<number | null>(null);
  const [tempSpeakerName, setTempSpeakerName] = useState("");

  // Auto-scroll control states
  const [isAutoScrollEnabled, setIsAutoScrollEnabled] = useState(true);
  const [isUserScrolled, setIsUserScrolled] = useState(false);

  // Translation states (Phase 6)
  const [selectedTargetLang, setSelectedTargetLang] = useState("es");
  const [activeLang, setActiveLang] = useState<"original" | string>("original");
  const [translations, setTranslations] = useState<Record<string, Turn[]>>({});
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [viewerMode, setViewerMode] = useState<"transcript" | "insights">("transcript");

  const audioRef = useRef<HTMLAudioElement>(null);
  const activeTurnRef = useRef<HTMLDivElement>(null);

  // Detect user manual scroll to avoid fighting the user
  useEffect(() => {
    function handleWheel(e: WheelEvent) {
      if (e.deltaY !== 0) {
        setIsUserScrolled(true);
      }
    }
    window.addEventListener("wheel", handleWheel, { passive: true });
    window.addEventListener("touchmove", () => setIsUserScrolled(true), { passive: true });
    return () => {
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("touchmove", () => setIsUserScrolled(true));
    };
  }, []);

  function handleResumeAutoScroll() {
    setIsUserScrolled(false);
    setIsAutoScrollEnabled(true);
    if (activeTurnRef.current) {
      activeTurnRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }

  // Fetch languages metadata
  const { data: langMeta } = useQuery({
    queryKey: ["languages"],
    queryFn: fetchLanguages,
    staleTime: 300000,
  });

  const availableTargetLanguages = langMeta?.targetLanguages ?? [
    { code: "es", name: "Spanish", nativeName: "Español" },
    { code: "fr", name: "French", nativeName: "Français" },
    { code: "de", name: "German", nativeName: "Deutsch" },
    { code: "ja", name: "Japanese", nativeName: "日本語" },
    { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
    { code: "zh", name: "Chinese (Simplified)", nativeName: "简体中文" },
    { code: "it", name: "Italian", nativeName: "Italiano" },
    { code: "pt", name: "Portuguese", nativeName: "Português" },
  ];

  async function handleTranslate() {
    if (translations[selectedTargetLang]) {
      setActiveLang(selectedTargetLang);
      return;
    }

    try {
      setIsTranslating(true);
      setTranslationError(null);
      const res = await translateJob(job.id, selectedTargetLang);
      setTranslations((prev) => ({
        ...prev,
        [selectedTargetLang]: res.turns,
      }));
      setActiveLang(selectedTargetLang);
    } catch (err: unknown) {
      setTranslationError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsTranslating(false);
    }
  }

  // Languages that already have a translation stored in PostgreSQL.
  // This is what makes translations survive an API restart: on load we ask the
  // server which languages exist for this job.
  const { data: storedTranslations } = useQuery({
    queryKey: ["translations", job.id],
    queryFn: () => fetchTranslations(job.id),
    staleTime: 60000,
  });

  useEffect(() => {
    const languages = storedTranslations?.availableLanguages ?? [];
    if (languages.length === 0) return;

    let cancelled = false;

    (async () => {
      try {
        // Calling the translate endpoint returns the stored row with `cached: true`,
        // so this rehydrates the viewer without paying for another LLM call.
        const entries = await Promise.all(
          languages.map(async (lang) => {
            const res = await translateJob(job.id, lang);
            return [lang, res.turns] as const;
          })
        );

        if (cancelled) return;

        setTranslations((prev) => {
          const next = { ...prev };
          for (const [lang, turns] of entries) {
            next[lang] = turns;
          }
          return next;
        });
      } catch {
        // A failed rehydrate must never stop the user reading the original transcript.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [storedTranslations, job.id]);

  // Load custom speaker names from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`speaker_names_${job.id}`);
      if (saved) {
        setSpeakerMap(JSON.parse(saved));
      }
    } catch {
      // Ignore localStorage errors
    }
  }, [job.id]);

  function saveSpeakerName(speakerIndex: number, newName: string) {
    const trimmed = newName.trim();
    const updated = {
      ...speakerMap,
      [speakerIndex]: trimmed || `Speaker ${speakerIndex + 1}`,
    };
    setSpeakerMap(updated);
    try {
      localStorage.setItem(`speaker_names_${job.id}`, JSON.stringify(updated));
    } catch {}
    setEditingSpeaker(null);
  }

  // Fetch transcript data using TanStack Query
  const { data, isLoading, error } = useQuery({
    queryKey: ["transcript", job.id],
    queryFn: () => fetchTranscript(job.id),
    staleTime: 60000,
  });

  const turns = data?.turns ?? [];
  const currentTurns = activeLang === "original" ? turns : (translations[activeLang] ?? turns);

  // Seek to seconds and play audio
  function seekTo(seconds: number, forcePlay = true) {
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      if (forcePlay) {
        audioRef.current.play().catch(() => {});
        setIsPlaying(true);
      }
    }
  }

  // Scrubber drag: seeks without forcing playback if paused
  function handleScrub(seconds: number) {
    setCurrentTime(seconds);
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
    }
  }

  // Speed change
  function handleSpeedChange(newSpeed: number) {
    setSpeed(newSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = newSpeed;
    }
  }

  const activeTurnIndex = currentTurns.findIndex(
    (t) => currentTime >= t.start && currentTime < t.end
  );

  // Auto-scroll to active turn ONLY when active turn changes
  useEffect(() => {
    if (isAutoScrollEnabled && !isUserScrolled && activeTurnRef.current) {
      activeTurnRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [activeTurnIndex, isAutoScrollEnabled, isUserScrolled]);

  const filteredTurns = currentTurns.filter((turn) => {
    if (!searchQuery) return true;
    const speakerLabel = speakerMap[turn.speaker] ?? `Speaker ${turn.speaker + 1}`;
    return (
      turn.text.toLowerCase().includes(searchQuery.toLowerCase()) ||
      speakerLabel.toLowerCase().includes(searchQuery.toLowerCase())
    );
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 space-y-3 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <p className="text-sm font-medium">Fetching transcript...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-sm text-rose-600 bg-rose-50 dark:bg-rose-950/30 rounded-xl border border-rose-200 dark:border-rose-900">
        <AlertCircle className="w-6 h-6 mx-auto mb-2 text-rose-500" />
        <p className="font-semibold">Transcript Unavailable</p>
        <p className="text-xs mt-1 text-slate-500">{String(error)}</p>
      </div>
    );
  }

  const audioSrc = customAudioUrl || getAudioUrl(job.id);

  return (
    <div className="space-y-4">
      {/* Top Header Card */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate max-w-sm sm:max-w-md">
              {job.originalFilename}
            </h2>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
              <Sparkles className="w-3 h-3" />
              {data?.provider || "NVIDIA Nemotron"}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {turns.length} speaker turns • Click any phrase to seek audio • Click speaker name to
            rename
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <ExportMenu
            turns={currentTurns}
            speakerMap={speakerMap}
            baseFilename={`${job.originalFilename.replace(/\.[^/.]+$/, "")}${activeLang !== "original" ? `_${activeLang}` : ""}`}
          />
        </div>
      </div>

      {/* Sticky Audio Control Bar */}
      <div className="sticky top-4 z-30 p-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (audioRef.current) {
                  if (isPlaying) {
                    audioRef.current.pause();
                    setIsPlaying(false);
                  } else {
                    audioRef.current.play().catch(() => {});
                    setIsPlaying(true);
                  }
                }
              }}
              className="w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 shadow transition-all hover:scale-105"
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </button>

            <button
              type="button"
              onClick={() => seekTo(Math.max(0, currentTime - 5))}
              title="Rewind 5 seconds"
              className="p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 font-mono text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {formatTime(currentTime)}
              </span>
              <span>/</span>
              <span>{formatTime(mediaDuration > 0 ? mediaDuration : job.duration || 0)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setIsAutoScrollEnabled((prev) => {
                  const next = !prev;
                  if (next) setIsUserScrolled(false);
                  return next;
                });
              }}
              title={isAutoScrollEnabled ? "Auto-scroll is enabled" : "Auto-scroll is paused"}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all ${
                isAutoScrollEnabled && !isUserScrolled
                  ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Auto-scroll</span>
            </button>

            <PlaybackSpeedControl currentSpeed={speed} onSpeedChange={handleSpeedChange} />

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search dialogue..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-40 sm:w-44 text-xs rounded-lg pl-8 pr-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none transition-all"
              />
            </div>
          </div>
        </div>

        {/* Audio Scrubber Bar */}
        <div className="mt-2.5 flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={(mediaDuration > 0 ? mediaDuration : job.duration || 0) || 1}
            step={0.1}
            value={currentTime}
            onChange={(e) => handleScrub(parseFloat(e.target.value))}
            className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
          />
        </div>

        <audio
          ref={audioRef}
          src={audioSrc}
          preload="auto"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (!Number.isNaN(d) && d > 0) {
              setMediaDuration(d);
            }
          }}
          onLoadedData={(e) => {
            const d = e.currentTarget.duration;
            if (!Number.isNaN(d) && d > 0) {
              setMediaDuration(d);
            }
          }}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (!Number.isNaN(d) && d > 0) {
              setMediaDuration(d);
            }
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          className="hidden"
        />
      </div>

      {/* Sub-Tabs: Dialogue Turns vs AI Insights (Phase 8) */}
      <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl w-fit text-xs font-semibold">
        <button
          type="button"
          onClick={() => setViewerMode("transcript")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
            viewerMode === "transcript"
              ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs"
              : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Dialogue Transcript</span>
        </button>

        <button
          type="button"
          onClick={() => setViewerMode("insights")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
            viewerMode === "insights"
              ? "bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs"
              : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
          <span>AI Insights & Action Items</span>
        </button>
      </div>

      {viewerMode === "insights" ? (
        <TranscriptInsightsView jobId={job.id} onSeek={seekTo} speakerMap={speakerMap} />
      ) : (
        <>
          {/* Phase 6: Translation & Multi-language Toggle Bar */}
          <div className="p-3.5 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 shrink-0 mr-1">
                <Globe className="w-4 h-4 text-indigo-500" />
                Language:
              </span>

              {/* Original language toggle */}
              <button
                type="button"
                onClick={() => setActiveLang("original")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                  activeLang === "original"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
                }`}
              >
                Original ({job.language || "en-US"})
              </button>

              {/* Toggle buttons for translated languages */}
              {Object.keys(translations).map((langCode) => {
                const langMetaObj = availableTargetLanguages.find((l) => l.code === langCode);
                const label = langMetaObj
                  ? `${langMetaObj.name} (${langCode})`
                  : langCode.toUpperCase();
                return (
                  <button
                    key={langCode}
                    type="button"
                    onClick={() => setActiveLang(langCode)}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                      activeLang === langCode
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Translation trigger controls */}
            <div className="flex items-center gap-2 self-end md:self-auto">
              <select
                value={selectedTargetLang}
                onChange={(e) => setSelectedTargetLang(e.target.value)}
                disabled={isTranslating}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-medium"
              >
                {availableTargetLanguages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.nativeName})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleTranslate}
                disabled={isTranslating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-semibold shadow-sm transition-all disabled:opacity-60"
              >
                {isTranslating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Translating...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>
                      {translations[selectedTargetLang] ? "Switch to " : "Translate to "}
                      {availableTargetLanguages.find((l) => l.code === selectedTargetLang)?.name ??
                        selectedTargetLang}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {translationError && (
            <div className="p-3 text-xs text-rose-600 bg-rose-50 dark:bg-rose-950/40 rounded-xl border border-rose-200 dark:border-rose-900 flex items-center justify-between">
              <span>Translation Error: {translationError}</span>
              <button
                type="button"
                onClick={() => setTranslationError(null)}
                className="font-semibold ml-2 underline hover:no-underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Transcript Turns List */}
          <div className="space-y-3 pb-16">
            {filteredTurns.length === 0 ? (
              <div className="text-center p-12 text-slate-400 text-sm">
                No matching lines found for "{searchQuery}".
              </div>
            ) : (
              filteredTurns.map((turn) => {
                const originalIndex = currentTurns.indexOf(turn);
                const isActive = originalIndex === activeTurnIndex;
                const theme = SPEAKER_THEMES[turn.speaker % SPEAKER_THEMES.length];
                const speakerName = speakerMap[turn.speaker] ?? `Speaker ${turn.speaker + 1}`;

                return (
                  <div
                    key={`${turn.start}-${turn.speaker}-${turn.end}`}
                    ref={isActive ? activeTurnRef : null}
                    onClick={() => seekTo(turn.start, true)}
                    className={`group relative flex gap-3.5 p-4 rounded-2xl border transition-all cursor-pointer ${
                      isActive
                        ? `${theme.activeCard} ring-2 ring-indigo-500/20 scale-[1.005]`
                        : "border-slate-200/80 dark:border-slate-800/80 bg-white/70 dark:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-white dark:hover:bg-slate-800"
                    }`}
                  >
                    {/* Speaker Avatar */}
                    <div
                      className={`w-9 h-9 rounded-full ${theme.avatar} flex items-center justify-center text-xs font-bold shrink-0 shadow-sm`}
                    >
                      {speakerName.startsWith("Speaker ")
                        ? `S${turn.speaker + 1}`
                        : speakerName.slice(0, 2).toUpperCase()}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {editingSpeaker === turn.speaker ? (
                            <input
                              type="text"
                              autoFocus
                              value={tempSpeakerName}
                              onChange={(e) => setTempSpeakerName(e.target.value)}
                              onBlur={() => saveSpeakerName(turn.speaker, tempSpeakerName)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter")
                                  saveSpeakerName(turn.speaker, tempSpeakerName);
                                if (e.key === "Escape") setEditingSpeaker(null);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="text-xs font-bold px-1.5 py-0.5 rounded border border-indigo-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingSpeaker(turn.speaker);
                                setTempSpeakerName(speakerName);
                              }}
                              title="Click to rename speaker"
                              className={`text-xs font-bold px-2 py-0.5 rounded-full border ${theme.badge} hover:opacity-80 transition-opacity`}
                            >
                              {speakerName}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                          <Clock className="w-3 h-3" />
                          <span>{formatTime(turn.start)}</span>
                        </div>
                      </div>

                      <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed font-normal">
                        {renderHighlightedText(turn.text, searchQuery)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Floating Resume Auto-Scroll Pill */}
          {isUserScrolled && isAutoScrollEnabled && isPlaying && (
            <div className="fixed bottom-6 right-6 z-40">
              <button
                type="button"
                onClick={handleResumeAutoScroll}
                className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xl rounded-full transition-all hover:scale-105 active:scale-95"
              >
                <ArrowDownToLine className="w-3.5 h-3.5 animate-bounce" />
                <span>Auto-scroll paused • Click to resume</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
