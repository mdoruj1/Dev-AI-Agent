import type {
  AgentsResponse,
  AppConfig,
  Approval,
  ArtifactsResponse,
  AuthConfig,
  Commit,
  DevelopmentTask,
  FileListResponse,
  LedgerEvent,
  ProjectDetail,
  ProjectSummary,
  ReviewRun,
  Stats,
  TestRun,
  User,
} from "./types";

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";
const TOKEN_KEY = "devteam.token";

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? "";
}

export function setToken(token: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && init.body) {
    headers.set("Content-Type", "application/json");
  }
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${BASE}${path}`, { ...init, headers });
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? body);
    } catch {
      /* keep the status message */
    }
    throw new ApiError(response.status, detail);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  base: BASE,
  config: () => request<AppConfig>("/api/config"),
  authConfig: () => request<AuthConfig>("/api/auth/config"),
  me: () => request<{ user: User | null; auth_required: boolean }>("/api/auth/me"),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, password: string, name: string) =>
    request<{ token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, name }),
    }),
  stats: () => request<Stats>("/api/stats"),
  projects: () => request<ProjectSummary[]>("/api/projects"),
  project: (id: number | string) => request<ProjectDetail>(`/api/projects/${id}`),
  createProject: (body: {
    name: string;
    requirements: string;
    tech_preferences?: Record<string, string>;
  }) =>
    request<ProjectDetail>("/api/projects", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateProject: (id: number | string, body: Record<string, unknown>) =>
    request<ProjectDetail>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  start: (id: number | string) => request(`/api/projects/${id}/start`, { method: "POST" }),
  rerun: (id: number | string) => request(`/api/projects/${id}/rerun`, { method: "POST" }),
  pause: (id: number | string) => request(`/api/projects/${id}/pause`, { method: "POST" }),
  resume: (id: number | string) => request(`/api/projects/${id}/resume`, { method: "POST" }),
  cancel: (id: number | string) => request(`/api/projects/${id}/cancel`, { method: "POST" }),
  approve: (id: number | string, approve: boolean, feedback = "") =>
    request(`/api/projects/${id}/approve`, {
      method: "POST",
      body: JSON.stringify({ approve, feedback }),
    }),
  feedback: (id: number | string, message: string, agent = "all") =>
    request(`/api/projects/${id}/feedback`, {
      method: "POST",
      body: JSON.stringify({ message, agent }),
    }),
  agents: (id: number | string) => request<AgentsResponse>(`/api/projects/${id}/agents`),
  tasks: (id: number | string) => request<DevelopmentTask[]>(`/api/projects/${id}/tasks`),
  files: (id: number | string) => request<FileListResponse>(`/api/projects/${id}/files`),
  file: (id: number | string, path: string) =>
    request<{ path: string; content: string }>(
      `/api/projects/${id}/files?path=${encodeURIComponent(path)}`,
    ),
  commits: (id: number | string) => request<Commit[]>(`/api/projects/${id}/commits`),
  tests: (id: number | string) => request<TestRun[]>(`/api/projects/${id}/tests`),
  reviews: (id: number | string) => request<ReviewRun[]>(`/api/projects/${id}/reviews`),
  logs: (id: number | string, after = 0) =>
    request<LedgerEvent[]>(`/api/projects/${id}/logs?after=${after}`),
  artifacts: (id: number | string) => request<ArtifactsResponse>(`/api/projects/${id}/artifacts`),
  approvals: (id: number | string) => request<Approval[]>(`/api/projects/${id}/approvals`),
  report: (id: number | string) => request<{ markdown: string }>(`/api/projects/${id}/report`),
  upload: (id: number | string, files: File[]) => {
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    return request<{ attachments: { name: string; path: string; size: number }[] }>(
      `/api/projects/${id}/attachments`,
      { method: "POST", body: form },
    );
  },
};

export function eventsUrl(projectId: number | string): string {
  const token = getToken();
  const suffix = token ? `&token=${encodeURIComponent(token)}` : "";
  return `${BASE}/api/projects/${projectId}/events?after=0${suffix}`;
}

export function downloadUrl(projectId: number | string): string {
  const token = getToken();
  const suffix = token ? `?token=${encodeURIComponent(token)}` : "";
  return `${BASE}/api/projects/${projectId}/download${suffix}`;
}
