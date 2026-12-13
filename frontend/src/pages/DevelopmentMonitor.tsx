import { useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CheckCircle2,
  Clock,
  Code2,
  GitCommit,
  Layers,
  ListTodo,
  Loader2,
  Server,
} from "lucide-react";
import { api } from "../api";
import { ActivityFeed } from "../components/ActivityFeed";
import {
  Badge,
  Card,
  EmptyState,
  PageLoader,
  Progress,
  cn,
} from "../components/ui";
import { formatDateTime, formatPercent } from "../lib/format";
import type { ProjectContextValue } from "../lib/hooks";
import type { DevelopmentTask } from "../types";

function taskTone(status: string): "green" | "amber" | "slate" | "blue" {
  if (status === "done") return "green";
  if (status === "in_progress") return "blue";
  if (status === "blocked") return "amber";
  return "slate";
}

function TaskColumn({
  title,
  icon,
  tasks,
}: {
  title: string;
  icon: React.ReactNode;
  tasks: DevelopmentTask[];
}) {
  const done = tasks.filter((task) => task.status === "done").length;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-accent-soft">{icon}</span>
          <h3 className="text-sm font-semibold text-white">{title}</h3>
        </div>
        <Badge tone="slate">
          {done}/{tasks.length}
        </Badge>
      </div>
      <Progress value={tasks.length ? (done / tasks.length) * 100 : 0} className="mt-3" tone="green" />
      {tasks.length === 0 ? (
        <p className="mt-4 text-[13px] text-slate-500">No tasks assigned yet.</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {tasks.map((task) => (
            <li
              key={task.id}
              className="rounded-xl border border-white/[0.05] bg-white/[0.015] p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono text-slate-500">{task.ref}</p>
                  <p className="mt-0.5 text-[13px] leading-snug text-slate-200">{task.title}</p>
                </div>
                <Badge tone={taskTone(task.status)}>{task.status.replaceAll("_", " ")}</Badge>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span className="chip">{task.priority}</span>
                {task.completed_at && (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3 text-accent-green" />
                    {formatDateTime(task.completed_at)}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function DevelopmentMonitorPage() {
  const { pid, project, agents, events, active } = useOutletContext<ProjectContextValue>();

  const tasks = useQuery({
    queryKey: ["tasks", pid],
    queryFn: () => api.tasks(pid),
    refetchInterval: active ? 3000 : false,
  });
  const files = useQuery({
    queryKey: ["files", pid],
    queryFn: () => api.files(pid),
    refetchInterval: active ? 6000 : false,
  });

  const rows = tasks.data ?? [];
  const frontend = rows.filter((task) => task.owner === "frontend");
  const backend = rows.filter((task) => task.owner === "backend");
  const done = rows.filter((task) => task.status === "done").length;
  const commits = files.data?.git ?? [];
  const latestTests = project.tests;

  const activeAgents = agents.agents.filter((agent) => agent.status === "working");

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Tasks complete</p>
            <ListTodo className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">
            {done}/{rows.length}
          </p>
          <Progress value={rows.length ? (done / rows.length) * 100 : 0} className="mt-2" tone="green" />
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Files generated</p>
            <Layers className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">{project.files}</p>
          <p className="mt-1 text-[11px] text-slate-500">{commits.length} Git commits</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Iteration</p>
            <GitCommit className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">#{project.iteration}</p>
          <p className="mt-1 text-[11px] text-slate-500">{activeAgents.length} agents working</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Test status</p>
            {latestTests ? (
              latestTests.failed + latestTests.errors === 0 ? (
                <CheckCircle2 className="h-4 w-4 text-accent-green" />
              ) : (
                <Activity className="h-4 w-4 text-accent-red" />
              )
            ) : (
              <Clock className="h-4 w-4 text-slate-500" />
            )}
          </div>
          <p className="mt-2 text-2xl font-semibold text-white">
            {latestTests ? `${latestTests.passed}/${latestTests.passed + latestTests.failed + latestTests.errors}` : "—"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {latestTests?.coverage != null ? `${formatPercent(latestTests.coverage)} coverage` : "No test run yet"}
          </p>
        </Card>
      </div>

      {activeAgents.length > 0 && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Loader2 className="h-4 w-4 animate-spin text-accent-soft" />
            <p className="text-sm text-slate-300">
              Working now:{" "}
              {activeAgents.map((agent) => (
                <span key={agent.key} className="mr-2 font-medium text-white">
                  {agent.name}
                </span>
              ))}
            </p>
            <Progress value={agents.progress} className="ml-auto w-40" showLabel />
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {tasks.isLoading ? (
          <PageLoader label="Loading tasks" />
        ) : (
          <>
            <TaskColumn title="Backend" icon={<Server className="h-4 w-4" />} tasks={backend} />
            <TaskColumn title="Frontend" icon={<Code2 className="h-4 w-4" />} tasks={frontend} />
          </>
        )}
      </div>

      {rows.length === 0 && !tasks.isLoading && (
        <EmptyState
          title="No development tasks yet"
          description="Tasks appear after the Product Manager and planner finish the backlog."
          icon={<ListTodo className="h-6 w-6" />}
        />
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-white">Commits</h2>
              <p className="text-xs text-slate-500">Real Git history in the generated workspace</p>
            </div>
            <GitCommit className="h-4 w-4 text-slate-500" />
          </div>
          {commits.length === 0 ? (
            <div className="p-5 text-[13px] text-slate-500">
              No commits yet. Every agent delivery and test run is committed.
            </div>
          ) : (
            <ol className="max-h-[420px] overflow-y-auto px-5 py-3">
              {commits.map((commit) => (
                <li key={commit.sha} className="flex gap-3 border-b border-white/[0.04] py-3 last:border-0">
                  <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-slate-500">
                    <GitCommit className="h-3 w-3" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-slate-200">{commit.message}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      <span className="font-mono text-accent-soft">{commit.sha}</span> · {commit.author} ·{" "}
                      {formatDateTime(commit.ts)}
                    </p>
                    {(commit.files ?? []).length > 0 && (
                      <p className="mt-1 truncate text-[11px] text-slate-600">{commit.files.join(", ")}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-white">Build feed</h2>
              <p className="text-xs text-slate-500">Live events from every agent</p>
            </div>
            <Activity className="h-4 w-4 text-slate-500" />
          </div>
          <div className="max-h-[420px] overflow-y-auto px-5 py-2">
            <ActivityFeed events={events} limit={60} compact />
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <h3 className="text-sm font-semibold text-white">Agent output</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {agents.agents.map((agent) => (
            <div key={agent.key} className="rounded-xl border border-white/[0.05] bg-white/[0.015] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-medium text-slate-200">{agent.name}</p>
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    agent.status === "completed"
                      ? "bg-accent-green"
                      : agent.status === "working"
                        ? "animate-pulse bg-accent"
                        : agent.status === "failed"
                          ? "bg-accent-red"
                          : "bg-slate-600",
                  )}
                />
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">
                {agent.error || agent.task || "Waiting for its turn"}
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
