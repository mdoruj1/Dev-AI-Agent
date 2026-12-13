export type ProjectStatus =
  | "created"
  | "running"
  | "paused"
  | "waiting_for_approval"
  | "completed"
  | "failed"
  | "cancelled"
  | "needs_human";

export type AgentStatus =
  | "idle"
  | "queued"
  | "working"
  | "completed"
  | "failed"
  | "cancelled"
  | "waiting_for_approval";

export interface User {
  id: number;
  email: string;
  name: string;
}

export interface AuthConfig {
  auth_required: boolean;
  demo: { email: string; password: string } | null;
}

export interface AppConfig {
  provider: string;
  model: string;
  simulated: boolean;
  docker: boolean;
  isolated: boolean;
  isolation: "docker" | "container" | "host";
  require_approval: boolean;
  auth_required: boolean;
  max_repairs: number;
  demo_seeded: boolean;
  version: string;
}

export interface TestSummary {
  passed: number;
  failed: number;
  errors: number;
  coverage: number | null;
  isolated: boolean;
}

export interface ReviewSummary {
  approved: boolean;
  findings: number;
}

export interface ProjectSummary {
  id: number;
  name: string;
  status: ProjectStatus;
  simulated: boolean;
  iteration: number;
  run_no: number;
  progress: number;
  current_node: string;
  created_at: string | null;
  updated_at: string | null;
  completed_at: string | null;
  files: number;
  tasks_done: number;
  tasks_total: number;
  tests: TestSummary | null;
  review: ReviewSummary | null;
}

export interface ProjectDetail extends ProjectSummary {
  requirements: string;
  tech_preferences: Record<string, string>;
  error: string | null;
  workspace: string;
}

export interface AgentState {
  key: string;
  name: string;
  role: string;
  description: string;
  status: AgentStatus;
  progress: number;
  task: string;
  duration_ms: number | null;
  started_at: string | null;
  finished_at: string | null;
  output: Record<string, unknown> | null;
  error: string | null;
}

export interface AgentsResponse {
  project_id: number;
  project_status: ProjectStatus;
  current_node: string;
  iteration: number;
  progress: number;
  agents: AgentState[];
}

export interface DevelopmentTask {
  id: number;
  ref: string;
  title: string;
  owner: "frontend" | "backend";
  priority: "must" | "should" | "could" | "wont";
  status: string;
  iteration: number;
  completed_at: string | null;
}

export interface LedgerEvent {
  id: number;
  ts: string;
  project_id: number | null;
  project_name?: string;
  agent: string;
  status: string;
  message: string;
  data: Record<string, unknown> | null;
}

export interface TestRun {
  id: number;
  iteration: number;
  passed: number;
  failed: number;
  errors: number;
  skipped: number;
  coverage: number | null;
  isolated: boolean;
  ok: boolean;
  output: string;
  created_at: string;
}

export interface Finding {
  severity: "low" | "medium" | "high";
  category: string;
  file: string;
  message: string;
  owner: string;
}

export interface ReviewRun {
  id: number;
  iteration: number;
  approved: boolean;
  findings: Finding[];
  summary: string;
  created_at: string;
}

export interface FileEntry {
  path: string;
  size: number;
  role: string;
  commit: string;
  updated_at: string;
}

export interface FileListResponse {
  files: FileEntry[];
  git: Commit[];
  root: string;
}

export interface Commit {
  sha: string;
  message: string;
  author: string;
  ts?: string;
  files: string[];
}

export interface ArtifactsResponse {
  prd: {
    overview?: string;
    problem_statement?: string;
    objectives?: string[];
    user_stories?: string[];
    functional?: string[];
    non_functional?: string[];
    acceptance_criteria?: string[];
    open_questions?: string[];
    backlog?: { id: string; title: string; owner: string; priority: string; description?: string }[];
  } | null;
  architecture: {
    stack?: Record<string, string>;
    folder_structure?: string[];
    api_endpoints?: string[];
    db_schema?: string;
    security_notes?: string[];
    scalability_notes?: string[];
    diagram_mermaid?: string;
  } | null;
  feedback: { message: string; agent: string; created_at: string }[];
}

export interface Approval {
  id: number;
  kind: string;
  status: string;
  reason: string;
  payload: Record<string, unknown>;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string;
}

export interface Stats {
  totals: {
    projects: number;
    active: number;
    completed: number;
    failed: number;
    cancelled: number;
    agent_executions: number;
    tests_passed: number;
    tests_failed: number;
    success_rate: number;
    avg_coverage: number | null;
  };
  recent_projects: {
    id: number;
    name: string;
    status: ProjectStatus;
    simulated: boolean;
    progress: number;
    created_at: string | null;
  }[];
  recent_events: LedgerEvent[];
  provider: { provider: string; model: string; simulated: boolean };
}
