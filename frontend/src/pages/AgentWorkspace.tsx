import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ClipboardList,
  Cpu,
  MessageSquare,
  Send,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { api } from "../api";
import { ActivityFeed } from "../components/ActivityFeed";
import { AgentCard } from "../components/AgentCard";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageLoader,
  Textarea,
} from "../components/ui";
import type { ProjectContextValue } from "../lib/hooks";

const AGENT_ORDER = ["pm", "architect", "frontend", "backend", "reviewer", "tester"];

export function AgentWorkspacePage() {
  const { pid, project, agents, events, active, refresh } = useOutletContext<ProjectContextValue>();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const [agent, setAgent] = useState("all");
  const [feedbackError, setFeedbackError] = useState("");

  const artifacts = useQuery({
    queryKey: ["artifacts", pid],
    queryFn: () => api.artifacts(pid),
    refetchInterval: active ? 5000 : false,
  });

  const feedback = useMutation({
    mutationFn: () => api.feedback(pid, message.trim(), agent),
    onSuccess: () => {
      setMessage("");
      setFeedbackError("");
      void queryClient.invalidateQueries({ queryKey: ["logs", pid] });
      refresh();
    },
    onError: (error) => setFeedbackError(error instanceof Error ? error.message : "Feedback failed"),
  });

  const ordered = AGENT_ORDER.map((key) => agents.agents.find((item) => item.key === key)).filter(
    (item): item is NonNullable<typeof item> => Boolean(item),
  );
  const extra = agents.agents.filter((item) => !AGENT_ORDER.includes(item.key));

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="space-y-6 xl:col-span-2">
        {project.status === "created" && (
          <Alert tone="info" title="Ready when you are">
            Start the workflow above. The Product Manager begins with your requirements and the team
            proceeds through the graph.
          </Alert>
        )}

        {project.status === "waiting_for_approval" && (
          <Alert tone="warning" title="Approval gate" action={<UserCheck className="h-4 w-4" />}>
            Execution is paused until you approve the generated code. Use the approval banner above or
            the button in the project header.
          </Alert>
        )}

        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-accent-soft" />
              The team
            </h2>
            <Badge tone="slate">{agents.agents.length} agents</Badge>
          </div>
          {agents.agents.length === 0 ? (
            <PageLoader label="Loading agents" />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {[...ordered, ...extra].map((item) => (
                <AgentCard key={item.key} agent={item} />
              ))}
            </div>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-5">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-accent-soft" />
              <h3 className="text-sm font-semibold text-white">PRD</h3>
            </div>
            {artifacts.data?.prd ? (
              <div className="mt-3 space-y-2 text-[13px] text-slate-400">
                <p className="text-slate-300">{artifacts.data.prd.overview}</p>
                <p>
                  <span className="text-slate-500">Objectives:</span>{" "}
                  {(artifacts.data.prd.objectives ?? []).length} ·{" "}
                  <span className="text-slate-500">Stories:</span>{" "}
                  {(artifacts.data.prd.user_stories ?? []).length} ·{" "}
                  <span className="text-slate-500">Acceptance:</span>{" "}
                  {(artifacts.data.prd.acceptance_criteria ?? []).length}
                </p>
                <p className="text-[11px] text-slate-600">
                  Full PRD is included in the final report and project documentation.
                </p>
              </div>
            ) : (
              <p className="mt-3 text-[13px] text-slate-500">The Product Manager has not delivered yet.</p>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-accent-soft" />
              <h3 className="text-sm font-semibold text-white">Architecture</h3>
            </div>
            {artifacts.data?.architecture ? (
              <div className="mt-3 space-y-2 text-[13px] text-slate-400">
                <div className="flex flex-wrap gap-1.5">
                  {Object.values(artifacts.data.architecture.stack ?? {}).map((value) => (
                    <span key={value} className="chip">
                      {value}
                    </span>
                  ))}
                </div>
                <p>
                  <span className="text-slate-500">Endpoints:</span>{" "}
                  {(artifacts.data.architecture.api_endpoints ?? []).length}
                </p>
                <p className="line-clamp-3 text-[12px] text-slate-500">
                  {artifacts.data.architecture.db_schema}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-[13px] text-slate-500">The Architect has not delivered yet.</p>
            )}
          </Card>
        </div>

        <Card className="p-5">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-accent-soft" />
            <h3 className="text-sm font-semibold text-white">Guide the team</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Feedback is stored, injected into the running graph state when possible, and carried into
            re-runs and the approval step.
          </p>
          <div className="mt-4 space-y-3">
            <Textarea
              label="Feedback"
              rows={3}
              placeholder="e.g. Prefer a PostgreSQL schema and add pagination to the list endpoint."
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="label">Target agent</span>
                <select className="input" value={agent} onChange={(event) => setAgent(event.target.value)}>
                  <option value="all">All agents</option>
                  <option value="pm">Product Manager</option>
                  <option value="architect">Architect</option>
                  <option value="frontend">Frontend</option>
                  <option value="backend">Backend</option>
                  <option value="reviewer">Reviewer</option>
                  <option value="tester">Tester</option>
                </select>
              </label>
              <Button
                variant="primary"
                icon={<Send className="h-4 w-4" />}
                loading={feedback.isPending}
                disabled={!message.trim()}
                onClick={() => feedback.mutate()}
              >
                Send feedback
              </Button>
            </div>
            {feedbackError && <Alert tone="error">{feedbackError}</Alert>}
          </div>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-white">Activity</h2>
              <p className="text-xs text-slate-500">{events.length} events this run</p>
            </div>
            <Activity className="h-4 w-4 text-slate-500" />
          </div>
          <div className="max-h-[640px] overflow-y-auto px-5 py-2">
            <ActivityFeed events={events} limit={80} compact />
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="text-sm font-semibold text-white">Run details</h3>
          <dl className="mt-3 space-y-2 text-[12px]">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Run</dt>
              <dd className="text-slate-300">#{project.run_no}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Iteration</dt>
              <dd className="text-slate-300">{project.iteration}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Current node</dt>
              <dd className="text-slate-300">{agents.current_node || "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Workspace</dt>
              <dd className="max-w-[60%] truncate text-right text-slate-300" title={project.workspace}>
                {project.workspace}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Tasks</dt>
              <dd className="text-slate-300">
                {project.tasks_done}/{project.tasks_total}
              </dd>
            </div>
          </dl>
        </Card>

        {events.length === 0 && (
          <EmptyState
            title="No events yet"
            description="Start the workflow to see the audit trail stream in."
            icon={<Activity className="h-6 w-6" />}
          />
        )}
      </div>
    </div>
  );
}
