import type {
  CandidateProfileResponse,
  JobDirection,
} from "@interview-mate/shared";

interface ApiErrorBody {
  error?: { message?: string };
}
export interface CandidateUser {
  id: string;
  email: string;
  displayName: string | null;
}

export interface CreateJobInput {
  userId: string;
  title: string;
  company?: string;
  direction: JobDirection;
  description: string;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    let message = `请求失败（HTTP ${response.status}）`;
    try {
      const body = (await response.json()) as ApiErrorBody;
      message = body.error?.message ?? message;
    } catch {
      // Keep the status-based fallback when the body is not JSON.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function ensureCandidate(
  email: string,
  displayName: string,
): Promise<CandidateUser> {
  const result = await request<{ user: CandidateUser }>("/api/profile/users", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
    }),
  });
  return result.user;
}

export async function uploadResume(
  userId: string,
  file: File,
  title: string,
): Promise<void> {
  const body = new FormData();
  body.set("userId", userId);
  if (title.trim()) {
    body.set("title", title.trim());
  }
  body.set("file", file);
  await request("/api/profile/resume", { method: "POST", body });
}

export async function createJob(input: CreateJobInput): Promise<void> {
  await request("/api/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function fetchCandidateProfile(
  userId: string,
): Promise<CandidateProfileResponse> {
  const query = new URLSearchParams({ userId });
  return request(`/api/profile?${query.toString()}`);
}

export function reanalyzeCandidateProfile(
  profile: CandidateProfileResponse,
): Promise<CandidateProfileResponse> {
  return request("/api/profile/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      userId: profile.user.id,
      ...(profile.sources.resume
        ? { resumeId: profile.sources.resume.id }
        : {}),
      ...(profile.sources.job ? { jobId: profile.sources.job.id } : {}),
    }),
  });
}
