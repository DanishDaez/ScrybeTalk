"use client";

import React, { useState } from "react";
import {
  Bot,
  User,
  Send,
  Sparkles,
  Loader2,
  Clock,
  ExternalLink,
  ShieldCheck,
  Wrench,
  HelpCircle,
  FileAudio,
} from "lucide-react";
import type { AgentChatMessage, TranscriptCitation } from "@transcribe/shared";
import { sendAgentChatMessage } from "../lib/api";

interface AgentChatViewProps {
  onOpenJobAndSeek?: (jobId: string, timestamp: number) => void;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const SUGGESTED_PROMPTS = [
  "What was discussed about AI in healthcare?",
  "List all action items across my transcripts",
  "What decisions were made regarding patient privacy and bias?",
  "What did the speakers say about virtual assistants?",
];

export function AgentChatView({ onOpenJobAndSeek }: AgentChatViewProps) {
  const [messages, setMessages] = useState<AgentChatMessage[]>([
    {
      role: "assistant",
      content:
        "Hello! I am your Transcribe AI Agent. I can search across all your previous transcripts and answer questions with verified, clickable audio citations. What would you like to explore?",
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [lastToolsUsed, setLastToolsUsed] = useState<string[]>([]);

  async function handleSend(textToSend?: string) {
    const query = (textToSend || input).trim();
    if (!query || isLoading) return;

    const userMessage: AgentChatMessage = {
      role: "user",
      content: query,
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsLoading(true);

    try {
      const history = messages.slice(-6);
      const res = await sendAgentChatMessage(query, history);

      const assistantMessage: AgentChatMessage = {
        role: "assistant",
        content: res.reply,
        citations: res.citations,
        timestamp: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, assistantMessage]);
      setLastToolsUsed(res.toolsUsed || []);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "Failed to connect to agent.";
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `⚠️ Error: ${errorMsg}`,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-col h-[750px] max-h-[85vh] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden animate-fadeIn">
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>Cross-Transcript Intelligence Agent</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                Phase 8
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Read-only agent equipped with search, segment retrieval, and citation verification.
            </p>
          </div>
        </div>

        {/* Security Badge */}
        <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>User-Isolated & Injection Guarded</span>
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`flex gap-3 max-w-3xl ${
              m.role === "user" ? "ml-auto justify-end" : "mr-auto justify-start"
            }`}
          >
            {m.role === "assistant" && (
              <div className="shrink-0 w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                <Bot className="w-4 h-4" />
              </div>
            )}

            <div
              className={`p-4 rounded-2xl space-y-3 text-xs leading-relaxed shadow-xs ${
                m.role === "user"
                  ? "bg-indigo-600 text-white rounded-tr-xs"
                  : "bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 rounded-tl-xs"
              }`}
            >
              {/* Message text */}
              <div className="whitespace-pre-wrap font-normal">{m.content}</div>

              {/* Clickable Citations (Phase 8 Acceptance Criteria) */}
              {m.citations && m.citations.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <FileAudio className="w-3 h-3 text-indigo-500" />
                    Verified Audio Citations ({m.citations.length})
                  </span>

                  <div className="flex flex-wrap gap-1.5">
                    {m.citations.map((c, cIdx) => (
                      <button
                        key={cIdx}
                        onClick={() => onOpenJobAndSeek?.(c.jobId, c.timestamp)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950 transition-all shadow-xs group"
                        title={`Open transcript and play from ${formatTime(c.timestamp)}`}
                      >
                        <Clock className="w-3 h-3 text-indigo-500 group-hover:scale-110 transition-transform" />
                        <span>
                          {c.jobTitle} @ {formatTime(c.timestamp)}
                        </span>
                        <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {m.role === "user" && (
              <div className="shrink-0 w-8 h-8 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center">
                <User className="w-4 h-4" />
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="flex items-center gap-3 mr-auto">
            <div className="shrink-0 w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              <span>Analyzing transcripts and verifying citations...</span>
            </div>
          </div>
        )}
      </div>

      {/* Suggested Questions Chips */}
      {messages.length <= 3 && !isLoading && (
        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-amber-500" />
            Suggested Questions:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_PROMPTS.map((prompt, idx) => (
              <button
                key={idx}
                onClick={() => handleSend(prompt)}
                className="px-2.5 py-1 text-[11px] font-medium bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg border border-slate-200 dark:border-slate-700 transition-all text-left"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tools Used Footer Indicator */}
      {lastToolsUsed.length > 0 && (
        <div className="px-4 py-1.5 bg-slate-100/60 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 text-[10px] text-slate-500 font-mono">
          <Wrench className="w-3 h-3 text-slate-400" />
          <span>Active tools:</span>
          {lastToolsUsed.map((t, idx) => (
            <span
              key={idx}
              className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-300"
            >
              {t}
            </span>
          ))}
        </div>
      )}

      {/* Chat Input Bar */}
      <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask anything about your past transcripts, meetings, and recordings..."
            disabled={isLoading}
            className="flex-1 px-4 py-2.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white"
          />

          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            className="flex items-center justify-center w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-md shadow-indigo-500/20 transition-all shrink-0"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
