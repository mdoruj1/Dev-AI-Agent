import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  FolderKanban,
  Gauge,
  Loader2,
  PlusCircle,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { api } from "../api";
import { ActivityFeed } from "../components/ActivityFeed";
import {
  Badge,
  Card,
  EmptyState,
  PageLoader,
  Progress,
  StatCard,
  StatusBadge,
  cn,
} from "../components/ui";
import { formatPercent, timeAgo } from "../lib/format";

export function DashboardPage() {
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 5000 });
  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects, refetchInterval: 5000 });

  if (stats.isLoading && projects.isLoading) return <PageLoader label="Loading your workspace" />;

  const totals = stats.data?.totals;
  const provider = stats.data?.provider;
  const recent = projects.data ?? [];
  const active = recent.filter((project) =>
    ["running", "paused", "waiting_for_approval"].includes(project.status),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Mission control</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">Dashboard</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-400">
            Your autonomous software team: plan, build, review, approve and test — with a complete audit
            trail for every project.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn-secondary"
            onClick={() => {
              void stats.refetch();
              void projects.refetch();
            }}
          >
            <RefreshCw className={cn("h-4 w-4", stats.isFetching && "animate-spin")} />
            Refresh
          </button>
          <Link to="/projects/new" className="btn-primary">
            <PlusCircle className="h-4 w-4" />
            New project
          </Link>
        </div>
      </div>

      {provider?.simulated && (
        <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-accent-amber/25 bg-accent-amber/[0.06] p-4 text-sm text-amber-100">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">SIMULATED development mode</p>
            <p className="mt-0.5 text-[13px] text-amber-100/80">
              No AI provider key is configured. Agent deliverables come from labelled deterministic
              templates, while Git commits, file writes, code review checks and pytest execution are real.
              Set <code className="rounded bg-black/30 px-1">OPENAI_API_KEY</code> or{" "}
              <code className="rounded bg-black/30 px-1">GEMINI_API_KEY</code> to use a live model.
            </p>
          </div>
          <Badge tone="amber" className="ml-auto">
            {provider.provider} · {provider.model}
          </Badge>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Projects"
          value={totals?.projects ?? 0}
          hint={`${totals?.active ?? 0} active · ${totals?.cancelled ?? 0} cancelled`}
          icon={<FolderKanban className="h-4 w-4" />}
          tone="violet"
        />
        <StatCard
          label="Success rate"
          value={`${totals?.success_rate ?? 0}%`}
          hint={`${totals?.completed ?? 0} completed · ${totals?.failed ?? 0} failed`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone="green"
        />
        <StatCard
          label="Tests"
          value={`${totals?.tests_passed ?? 0}/${(totals?.tests_passed ?? 0) + (totals?.tests_failed ?? 0)}`}
          hint={`${totals?.tests_failed ?? 0} failing assertions`}
          icon={<FlaskConical className="h-4 w-4" />}
          tone="cyan"
        />
        <StatCard
          label="Coverage"
          value={formatPercent(totals?.avg_coverage)}
          hint={`${totals?.agent_executions ?? 0} agent executions`}
          icon={<Gauge className="h-4 w-4" />}
          tone="amber"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-white">Projects</h2>
              <p className="text-xs text-slate-500">Newest first · {recent.length} total</p>
            </div>
            {active.length > 0 && (
              <Badge tone="blue" pulse>
                <Activity className="h-3 w-3" />
                {active.length} active
              </Badge>
            )}
          </div>

          {projects.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading projects…
            </div>
          ) : projects.isError ? (
            <div className="p-5 text-sm text-accent-red">{projects.error.message}</div>
          ) : recent.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No projects yet"
                description="Describe what you want to build and the team will produce a working, tested project."
                icon={<Sparkles className="h-6 w-6" />}
                action={
                  <Link to="/projects/new" className="btn-primary">
                    <PlusCircle className="h-4 w-4" />
                    Create your first project
                  </Link>
                }
              />
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.04]">
              {recent.slice(0, 8).map((project) => (
                <li key={project.id}>
                  <Link
                    to={`/projects/${project.id}/workspace`}
                    className="group flex flex-wrap items-center gap-3 px-5 py-3.5 transition hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-100 group-hover:text-white">
                          {project.name}
                        </span>
                        <StatusBadge status={project.status} />
                        {project.simulated && <Badge tone="amber">SIM</Badge>}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Run #{project.run_no} · {project.tasks_done}/{project.tasks_total} tasks ·{" "}
                        {project.files} files · updated {timeAgo(project.updated_at)}
                      </p>
                    </div>
                    <div className="flex w-40 items-center gap-2">
                      <Progress
                        value={project.progress}
                        tone={project.status === "failed" ? "red" : project.status === "completed" ? "green" : "accent"}
                      />
                      <span className="w-8 text-right text-[11px] text-slate-500">{project.progress}%</span>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-600 transition group-hover:translate-x-0.5 group-hover:text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-white">Live activity</h2>
              <p className="text-xs text-slate-500">Across all projects</p>
            </div>
            <Activity className="h-4 w-4 text-slate-500" />
          </div>
          <div className="max-h-[430px] overflow-y-auto px-5 py-2">
            <ActivityFeed events={stats.data?.recent_events ?? []} compact limit={40} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {[
          {
            icon: <Sparkles className="h-4 w-4" />,
            title: "1 · Describe",
            text: "Give the team requirements, tech preferences and optional attachments.",
          },
          {
            icon: <CheckCircle2 className="h-4 w-4" />,
            title: "2 · Approve",
            text: "The workflow pauses before executing generated code. You decide.",
          },
          {
            icon: <FlaskConical className="h-4 w-4" />,
            title: "3 · Verify",
            text: "pytest runs for real. Failures trigger root-cause analysis and repairs.",
          },
        ].map((step) => (
          <Card key={step.title} className="p-5" hover>
            <div className="inline-flex rounded-xl border border-accent/25 bg-accent/10 p-2 text-accent-soft">
              {step.icon}
            </div>
            <p className="mt-3 text-sm font-medium text-white">{step.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">{step.text}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
