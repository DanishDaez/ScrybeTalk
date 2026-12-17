import type { Job, Turn } from "@transcribe/shared";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export interface TranscriptResponse {
  jobId: string;
  status: string;
  provider: string;
  turns: Turn[];
  words?: Array<{ word: string; start: number; end: number }>;
  createdAt: string;
}

export interface HealthResponse {
  ok: boolean;
  database?: boolean;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) throw new Error(`API health check failed: ${res.statusText}`);
  return res.json();
}

export async function fetchJobs(): Promise<{ jobs: Job[] }> {
  const res = await fetch(`${API_BASE}/api/jobs`);
  if (!res.ok) throw new Error(`Failed to fetch jobs: ${res.statusText}`);
  return res.json();
}

export async function fetchJob(id: string): Promise<Job> {
  const res = await fetch(`${API_BASE}/api/jobs/${id}`);
  if (!res.ok) throw new Error(`Failed to fetch job ${id}: ${res.statusText}`);
  return res.json();
}

export async function fetchTranscript(jobId: string): Promise<TranscriptResponse> {
  const res = await fetch(`${API_BASE}/api/jobs/${jobId}/transcript`);
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Failed to fetch transcript: ${res.statusText}`);
  }
  return res.json();
}

export function uploadJob(
  file: File,
  language: string = "en-US",
  onProgress?: (percentage: number) => void,
  duration?: number
): Promise<Job> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("file", file);
    formData.append("language", language);
    if (duration && duration > 0) {
      formData.append("duration", duration.toString());
    }

    xhr.open("POST", `${API_BASE}/api/jobs`);

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percent = Math.round((event.loaded / event.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          resolve(data);
        } catch {
          reject(new Error("Invalid response from server"));
        }
      } else {
        try {
          const err = JSON.parse(xhr.responseText);
          reject(new Error(err.error || `Upload failed with status ${xhr.status}`));
        } catch {
          reject(new Error(`Upload failed with status ${xhr.status}`));
        }
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error during upload. Is the API server running?"));
    };

    xhr.send(formData);
  });
}

export async function deleteJob(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/jobs/${id}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Failed to delete job: ${res.statusText}`);
  }
}

export function getAudioUrl(jobId: string): string {
  return `${API_BASE}/api/jobs/${jobId}/audio`;
}

export interface LanguagesResponse {
  targetLanguages: Array<{ code: string; name: string; nativeName: string }>;
  sourceLanguages: Array<{ code: string; name: string; nativeName: string }>;
}

export async function fetchLanguages(): Promise<LanguagesResponse> {
  const res = await fetch(`${API_BASE}/api/languages`);
  if (!res.ok) throw new Error(`Failed to fetch languages: ${res.statusText}`);
  return res.json();
}

export interface TranslationResponse {
  jobId: string;
  targetLanguage: string;
  turns: Turn[];
  cached?: boolean;
}

export async function translateJob(
  jobId: string,
  targetLanguage: string
): Promise<TranslationResponse> {
  const res = await fetch(`${API_BASE}/api/jobs/${jobId}/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetLanguage }),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Translation request failed with status ${res.status}`);
  }

  return res.json();
}

export async function fetchTranslations(
  jobId: string
): Promise<{ jobId: string; availableLanguages: string[] }> {
  const res = await fetch(`${API_BASE}/api/jobs/${jobId}/translations`);
  if (!res.ok) throw new Error(`Failed to fetch translations: ${res.statusText}`);
  return res.json();
}

import type {
  TranscriptAnalysis,
  SearchTranscriptsResult,
  CrossTranscriptActionItem,
  ChatAgentResponse,
  AgentChatMessage,
} from "@transcribe/shared";

export async function fetchJobInsights(jobId: string): Promise<{ analysis: TranscriptAnalysis }> {
  const res = await fetch(`${API_BASE}/api/jobs/${jobId}/insights`);
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Failed to fetch insights: ${res.statusText}`);
  }
  return res.json();
}

export async function regenerateJobInsights(
  jobId: string
): Promise<{ analysis: TranscriptAnalysis }> {
  const res = await fetch(`${API_BASE}/api/jobs/${jobId}/insights`, { method: "POST" });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Failed to regenerate insights: ${res.statusText}`);
  }
  return res.json();
}

export async function searchAcrossTranscripts(
  query: string
): Promise<{ results: SearchTranscriptsResult[] }> {
  const res = await fetch(`${API_BASE}/api/insights/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error(`Failed to search transcripts: ${res.statusText}`);
  return res.json();
}

export async function fetchCrossTranscriptActionItems(): Promise<{
  actionItems: CrossTranscriptActionItem[];
}> {
  const res = await fetch(`${API_BASE}/api/insights/actions`);
  if (!res.ok) throw new Error(`Failed to fetch action items: ${res.statusText}`);
  return res.json();
}

export async function sendAgentChatMessage(
  message: string,
  history?: AgentChatMessage[]
): Promise<ChatAgentResponse> {
  const res = await fetch(`${API_BASE}/api/agent/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history }),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Agent chat failed: ${res.statusText}`);
  }
  return res.json();
}
