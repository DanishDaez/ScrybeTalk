"use client";

import React, { useState, useRef, useEffect } from "react";
import { Download, FileText, FileCode, Copy, Check, ChevronDown } from "lucide-react";
import type { Turn } from "@transcribe/shared";
import { exportToSrt, exportToVtt, exportToTxt, exportToJson } from "@transcribe/shared";

interface ExportMenuProps {
  turns: Turn[];
  speakerMap: Record<number, string>;
  baseFilename?: string;
}

export function ExportMenu({ turns, speakerMap, baseFilename = "transcript" }: ExportMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function triggerDownload(content: string, filename: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setIsOpen(false);
  }

  function handleExportSrt() {
    const srt = exportToSrt(turns, speakerMap);
    triggerDownload(srt, `${baseFilename}.srt`, "text/plain;charset=utf-8");
  }

  function handleExportVtt() {
    const vtt = exportToVtt(turns, speakerMap);
    triggerDownload(vtt, `${baseFilename}.vtt`, "text/vtt;charset=utf-8");
  }

  function handleExportTxt() {
    const txt = exportToTxt(turns, speakerMap);
    triggerDownload(txt, `${baseFilename}.txt`, "text/plain;charset=utf-8");
  }

  function handleExportJson() {
    const json = exportToJson({ turns, speakerMap });
    triggerDownload(json, `${baseFilename}.json`, "application/json;charset=utf-8");
  }

  async function handleCopy() {
    const txt = exportToTxt(turns, speakerMap);
    await navigator.clipboard.writeText(txt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    setIsOpen(false);
  }

  return (
    <div className="relative inline-block text-left" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <Download className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
        <span>Export</span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
      </button>

      {isOpen && (
        <div className="absolute right-0 z-50 mt-2 w-56 origin-top-right rounded-xl bg-white dark:bg-slate-800 p-1.5 shadow-xl ring-1 ring-black/5 dark:ring-white/10 divide-y divide-slate-100 dark:divide-slate-700/50">
          <div className="py-1">
            <button
              onClick={handleExportSrt}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 rounded-lg transition-colors"
            >
              <FileText className="w-4 h-4 text-indigo-500" />
              <div className="text-left">
                <p className="font-semibold">SubRip Subtitle (.srt)</p>
                <p className="text-[10px] text-slate-400">For YouTube, VLC, Premiere</p>
              </div>
            </button>

            <button
              onClick={handleExportVtt}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 rounded-lg transition-colors"
            >
              <FileCode className="w-4 h-4 text-emerald-500" />
              <div className="text-left">
                <p className="font-semibold">WebVTT (.vtt)</p>
                <p className="text-[10px] text-slate-400">For HTML5 video players</p>
              </div>
            </button>
          </div>

          <div className="py-1">
            <button
              onClick={handleExportTxt}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 rounded-lg transition-colors"
            >
              <FileText className="w-4 h-4 text-amber-500" />
              <div className="text-left">
                <p className="font-semibold">Plain Text (.txt)</p>
                <p className="text-[10px] text-slate-400">Formatted speaker dialogue</p>
              </div>
            </button>

            <button
              onClick={handleExportJson}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 rounded-lg transition-colors"
            >
              <FileCode className="w-4 h-4 text-purple-500" />
              <div className="text-left">
                <p className="font-semibold">JSON Data (.json)</p>
                <p className="text-[10px] text-slate-400">Full timestamped turn data</p>
              </div>
            </button>
          </div>

          <div className="pt-1">
            <button
              onClick={handleCopy}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-lg transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-500" />
                  <span className="text-emerald-600 font-semibold">Copied to clipboard!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-slate-400" />
                  <span>Copy transcript text</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
