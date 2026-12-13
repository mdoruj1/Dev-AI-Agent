import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Code2,
  Download,
  FileCode2,
  FlaskConical,
  LayoutGrid,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  TerminalSquare,
  XCircle,
} from "lucide-react";
import { api, downloadUrl } from "../api";
import { useProjectQuery } from "../lib/hooks";
import { useAgentsQuery, useLiveEvents, type ProjectContextValue } from "../lib/hooks";
import { formatDateTime, isActive } from "../lib/format";
import type { AgentsResponse, ProjectStatus } from "../types";
import { Alert, Badge, Button, Modal, Progress, StatusBadge, Textarea, cn } from "./ui";
import { Workflow } from "../lib/workflow";

const TABS = [
  { to: "workspace", label: "Agent Workspace", icon: LayoutGrid },
  { to: "monitor", label: "Development", icon: TerminalSquare },
  { to: "review", label: "Code Review", icon: ShieldCheck },
  { to: "testing", label: "Testing", icon: FlaskConical },
  { to: "files", label: "Explorer", icon: FileCode2 },
  { to: "report", label: "Final Report", icon: Code2 },
];

const ACTIVE_STATUSES: ProjectStatus[] = ["running", "paused", "waiting_for_approval"];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

export function ProjectLayout() {
  const params = useParams();
  const pid = Number(params.id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const projectQuery = useProjectQuery(pid);
  const project = projectQuery.data;
  const active = project ? isActive(project.status) : false;
  const agentsQuery = useAgentsQuery(pid, active);
  const { events } = useLiveEvents(pid, active);

  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalFeedback, setApprovalFeedback] = useState("");
  const [actionError, setActionError] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["project", pid] });
    void queryClient.invalidateQueries({ queryKey: ["agents", pid] });
    void queryClient.invalidateQueries({ queryKey: ["logs", pid] });
    void queryClient.invalidateQueries({ queryKey: ["stats"] });
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const action = useMutation({
    mutationFn: async (kind: "start" | "rerun" | "pause" | "resume" | "cancel") => {
      if (kind === "start") return api.start(pid);
      if (kind === "rerun") return api.rerun(pid);
      if (kind === "pause") return api.pause(pid);
      if (kind === "resume") return api.resume(pid);
      return api.cancel(pid);
    },
    onSuccess: () => {
      setActionError("");
      invalidate();
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  const decide = useMutation({
    mutationFn: (approve: boolean) => api.approve(pid, approve, approvalFeedback),
    onSuccess: () => {
      setApprovalOpen(false);
      setApprovalFeedback("");
      invalidate();
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  useEffect(() => {
    if (project?.status === "waiting_for_approval") setApprovalOpen(true);
  }, [project?.status]);

  const agents: AgentsResponse = useMemo(
    () =>
      agentsQuery.data ?? {
        project_id: pid,
        project_status: project?.status ?? "created",
        current_node: project?.current_node ?? "",
        iteration: project?.iteration ?? 0,
        progress: project?.progress ?? 0,
        agents: [],
      },
    [agentsQuery.data, pid, project?.status, project?.current_node, project?.iteration, project?.progress],
  );

  if (!Number.isFinite(pid)) {
    return (
      <Alert tone="error" title="Invalid project">
        The project id in the URL is not a number.
      </Alert>
    );
  }

  if (projectQuery.isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 py-24 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading project…
      </div>
    );
  }

  if (projectQuery.isError || !project) {
    return (
      <div className="space-y-4">
        <Alert tone="error" title="Project unavailable">
          {errorMessage(projectQuery.error)}
        </Alert>
        <Button variant="secondary" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => navigate("/")}>
          Back to dashboard
        </Button>
      </div>
    );
  }

  const status = project.status;
  const running = status === "running";
  const paused = status === "paused";
  const isCompleted = status === "completed";
  const canStart = status === "created";
  const canRerun = ["completed", "failed", "cancelled", "needs_human", "paused"].includes(status);
  const isActiveStatus = ACTIVE_STATUSES.includes(status);

  const context: ProjectContextValue = {
    pid,
    project,
    agents,
    events,
    active,
    refresh: invalidate,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <Link to="/" className="link inline-flex items-center gap-1">
          <ArrowLeft className="h-3.5 w-3.5" />
          Dashboard
        </Link>
        <span>/</span>
        <span className="text-slate-300">{project.name}</span>
      </div>

      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-tight text-white">{project.name}</h1>
              <StatusBadge status={status} />
              {project.simulated && <Badge tone="amber">SIMULATED</Badge>}
            </div>
            <p className="mt-1.5 text-sm text-slate-500">
              Run #{project.run_no} · Iteration {project.iteration} · Created {formatDateTime(project.created_at)}
              {project.completed_at ? ` · Completed ${formatDateTime(project.completed_at)}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canStart && (
              <Button
                variant="primary"
                icon={<Play className="h-4 w-4" />}
                loading={action.isPending}
                onClick={() => action.mutate("start")}
              >
                Start workflow
              </Button>
            )}
            {running && (
              <>
                <Button
                  icon={<Pause className="h-4 w-4" />}
                  loading={action.isPending}
                  onClick={() => action.mutate("pause")}
                >
                  Pause
                </Button>
                <Button
                  variant="danger"
                  icon={<Square className="h-4 w-4" />}
                  onClick={() => {
                    if (window.confirm("Cancel this workflow? Agents stop at the next step."))
                      action.mutate("cancel");
                  }}
                >
                  Cancel
                </Button>
              </>
            )}
            {paused && (
              <>
                <Button
                  variant="primary"
                  icon={<Play className="h-4 w-4" />}
                  loading={action.isPending}
                  onClick={() => action.mutate("resume")}
                >
                  Resume
                </Button>
                <Button variant="danger" onClick={() => action.mutate("cancel")}>
                  Cancel
                </Button>
              </>
            )}
            {status === "waiting_for_approval" && (
              <Button
                variant="primary"
                icon={<CheckCircle2 className="h-4 w-4" />}
                onClick={() => setApprovalOpen(true)}
              >
                Review approval
              </Button>
            )}
            {canRerun && status !== "paused" && (
              <Button
                icon={<RotateCcw className="h-4 w-4" />}
                loading={action.isPending}
                onClick={() => action.mutate("rerun")}
              >
                Re-run
              </Button>
            )}
            {isCompleted && (
              <a className="btn-secondary" href={downloadUrl(pid)}>
                <Download className="h-4 w-4" />
                Download ZIP
              </a>
            )}
          </div>
        </div>

        <div className="mt-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              {status === "waiting_for_approval"
                ? "Paused at the human approval gate"
                : project.current_node
                  ? `Current node: ${project.current_node.replaceAll("_", " ")}`
                  : "Workflow progress"}
            </span>
            <span>{project.progress}%</span>
          </div>
          <Progress
            value={project.progress}
            showLabel
            tone={status === "failed" || status === "needs_human" ? "red" : isCompleted ? "green" : "accent"}
          />
        </div>

        {project.error && (
          <div className="mt-4">
            <Alert tone="error" title="Last error">
              {project.error}
            </Alert>
          </div>
        )}

        {actionError && (
          <div className="mt-4">
            <Alert tone="error" title="Action failed">
              {actionError}
            </Alert>
          </div>
        )}
      </div>

      {status === "waiting_for_approval" && (
        <Alert
          tone="warning"
          title="Human approval required"
          action={
            <Button variant="primary" onClick={() => setApprovalOpen(true)}>
              Decide
            </Button>
          }
        >
          The workflow is paused before executing the generated code with pytest. Review the generated
          files and approve or reject the run.
        </Alert>
      )}

      {status === "needs_human" && (
        <Alert tone="error" title="Repair limit reached">
          The team could not make the tests pass within the configured repair limit. Inspect the testing
          output, add feedback or fix the project, then re-run.
        </Alert>
      )}

      <div className="card p-5">
        <Workflow agents={agents.agents} projectStatus={status} />
      </div>

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-white/[0.06] bg-white/[0.02] p-1">
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              cn(
                "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition",
                isActive
                  ? "bg-white/[0.08] text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200",
              )
            }
          >
            <tab.icon className="h-3.5 w-3.5" />
            {tab.label}
          </NavLink>
        ))}
      </nav>

      <Outlet context={context} />

      <Modal
        open={approvalOpen}
        title="Approve code execution"
        description="The Testing agent will run pytest against the generated project."
        onClose={() => {
          if (!decide.isPending) setApprovalOpen(false);
        }}
        footer={
          <>
            <Button
              variant="danger"
              icon={<XCircle className="h-4 w-4" />}
              loading={decide.isPending}
              onClick={() => decide.mutate(false)}
            >
              Reject
            </Button>
            <Button
              variant="success"
              icon={<CheckCircle2 className="h-4 w-4" />}
              loading={decide.isPending}
              onClick={() => decide.mutate(true)}
            >
              Approve & run tests
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[13px] text-slate-400">
            <p>
              Generated files are written to <code className="text-slate-300">{project.workspace}</code>{" "}
              and committed to Git. Execution isolation is decided by the backend configuration
              (Docker sandbox or scrubbed host process).
            </p>
          </div>
          <Textarea
            label="Feedback for the team (optional)"
            placeholder="Anything the agents should consider while testing or repairing?"
            value={approvalFeedback}
            onChange={(event) => setApprovalFeedback(event.target.value)}
            rows={3}
          />
          {decide.isError && (
            <Alert tone="error">{errorMessage(decide.error)}</Alert>
          )}
        </div>
      </Modal>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          {isActiveStatus ? (
            <Loader2 className="h-3 w-3 animate-spin text-accent-soft" />
          ) : (
            <CheckCircle2 className="h-3 w-3" />
          )}
          Live updates stream over SSE; the UI also polls as a fallback.
        </span>
        <span>Project #{project.id}</span>
      </div>
    </div>
  );
}
