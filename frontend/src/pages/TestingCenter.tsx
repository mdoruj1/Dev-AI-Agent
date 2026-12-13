import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  Gauge,
  Server,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { api } from "../api";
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

export function TestingCenterPage() {
  const { pid, active } = useOutletContext<ProjectContextValue>();
  const tests = useQuery({
    queryKey: ["tests", pid],
    queryFn: () => api.tests(pid),
    refetchInterval: active ? 4000 : false,
  });
  const [openRun, setOpenRun] = useState<number | null>(null);

  const rows = tests.data ?? [];

  useEffect(() => {
    if (rows.length && openRun === null) setOpenRun(rows[0].id);
  }, [rows, openRun]);

  if (tests.isLoading) return <PageLoader label="Loading test runs" />;

  if (!rows.length) {
    return (
      <EmptyState
        title="No test runs yet"
        description="The Testing agent writes pytest coverage for the acceptance criteria and executes it after you approve code execution. Failures trigger root-cause analysis and a repair loop."
        icon={<FlaskConical className="h-6 w-6" />}
      />
    );
  }

  const latest = rows[0];
  const total = latest.passed + latest.failed + latest.errors + latest.skipped;
  const passRate = total ? (latest.passed / total) * 100 : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Latest verdict</p>
            {latest.ok ? (
              <CheckCircle2 className="h-4 w-4 text-accent-green" />
            ) : (
              <XCircle className="h-4 w-4 text-accent-red" />
            )}
          </div>
          <p className={cn("mt-2 text-xl font-semibold", latest.ok ? "text-accent-green" : "text-accent-red")}>
            {latest.ok ? "All tests passed" : "Tests failing"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Iteration {latest.iteration} · {formatDateTime(latest.created_at)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Assertions</p>
            <FlaskConical className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-xl font-semibold text-white">
            {latest.passed}
            <span className="text-sm text-slate-500"> / {total}</span>
          </p>
          <Progress value={passRate} className="mt-2" tone={latest.ok ? "green" : "red"} />
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Coverage</p>
            <Gauge className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-xl font-semibold text-white">{formatPercent(latest.coverage)}</p>
          <Progress value={latest.coverage ?? 0} className="mt-2" tone="accent" />
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Execution isolation</p>
            {latest.isolated ? (
              <ShieldCheck className="h-4 w-4 text-accent-green" />
            ) : (
              <Server className="h-4 w-4 text-accent-amber" />
            )}
          </div>
          <p className="mt-2 text-xl font-semibold text-white">{latest.isolated ? "Sandboxed" : "Host"}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {latest.isolated
              ? "Executed in a no-network container"
              : "Scrubbed environment, not container-isolated"}
          </p>
        </Card>
      </div>

      {!latest.isolated && (
        <div className="flex items-start gap-3 rounded-2xl border border-accent-amber/25 bg-accent-amber/[0.06] p-4 text-[13px] text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">This run executed on the host</p>
            <p className="mt-0.5 text-amber-100/80">
              The generated code ran in a scrubbed subprocess with a timeout, but without a container
              boundary. Enable <code className="rounded bg-black/30 px-1">DOCKER_EXECUTION_ENABLED=true</code>{" "}
              for a no-network, resource-limited sandbox.
            </p>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {rows.map((run) => {
          const expanded = openRun === null ? run.id === rows[0].id : openRun === run.id;
          return (
            <Card key={run.id} className="overflow-hidden">
              <button
                className="flex w-full flex-wrap items-center gap-3 px-5 py-3.5 text-left transition hover:bg-white/[0.02]"
                onClick={() => setOpenRun(expanded ? -1 : run.id)}
              >
                {expanded ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-slate-100">
                      Iteration {run.iteration} · run #{run.id}
                    </span>
                    <Badge tone={run.ok ? "green" : "red"}>{run.ok ? "passed" : "failed"}</Badge>
                    <Badge tone={run.isolated ? "green" : "amber"}>
                      {run.isolated ? "isolated" : "host"}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {formatDateTime(run.created_at)} · {run.passed} passed · {run.failed} failed ·{" "}
                    {run.errors} errors · {run.skipped} skipped
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Gauge className="h-3.5 w-3.5" />
                    {formatPercent(run.coverage)}
                  </span>
                </div>
              </button>
              {expanded && (
                <div className="border-t border-white/[0.06] bg-black/20 p-4">
                  <pre className="code-block max-h-[420px] whitespace-pre-wrap">{run.output || "No output captured."}</pre>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <FlaskConical className="h-4 w-4 text-accent-soft" />
          The self-healing loop
        </h3>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
          A failing run is passed to the Bug Analysis step, which identifies the owning developer and
          root cause. That developer rewrites the affected files, the suite runs again, and the loop
          repeats up to the configured repair limit before escalating to a human. The approval you gave
          covers the repair loop, so you are not asked again for every attempt.
        </p>
      </Card>
    </div>
  );
}
