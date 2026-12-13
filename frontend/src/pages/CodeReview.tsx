import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Filter,
  ListChecks,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
} from "lucide-react";
import { api } from "../api";
import {
  Badge,
  Card,
  EmptyState,
  PageLoader,
  Tabs,
  cn,
} from "../components/ui";
import { formatDateTime } from "../lib/format";
import type { ProjectContextValue } from "../lib/hooks";
import type { Finding } from "../types";

type SeverityFilter = "all" | "high" | "medium" | "low";

function severityTone(severity: Finding["severity"]): "red" | "amber" | "slate" {
  if (severity === "high") return "red";
  if (severity === "medium") return "amber";
  return "slate";
}

export function CodeReviewPage() {
  const { pid, agents, active } = useOutletContext<ProjectContextValue>();
  const reviews = useQuery({
    queryKey: ["reviews", pid],
    queryFn: () => api.reviews(pid),
    refetchInterval: active ? 4000 : false,
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [filter, setFilter] = useState<SeverityFilter>("all");

  useEffect(() => {
    if (reviews.data?.length && selected === null) setSelected(reviews.data[0].id);
    if (reviews.data && !reviews.data.some((review) => review.id === selected)) {
      setSelected(reviews.data[0]?.id ?? null);
    }
  }, [reviews.data, selected]);

  if (reviews.isLoading) return <PageLoader label="Loading reviews" />;

  if (reviews.isError) {
    return (
      <Card className="p-5 text-sm text-accent-red">
        Could not load reviews: {reviews.error.message}
      </Card>
    );
  }

  const rows = reviews.data ?? [];
  const review = rows.find((item) => item.id === selected) ?? rows[0];
  const findings = review?.findings ?? [];
  const filtered = filter === "all" ? findings : findings.filter((item) => item.severity === filter);
  const counts = {
    high: findings.filter((item) => item.severity === "high").length,
    medium: findings.filter((item) => item.severity === "medium").length,
    low: findings.filter((item) => item.severity === "low").length,
  };
  const reviewer = agents.agents.find((agent) => agent.key === "reviewer");

  if (!rows.length) {
    return (
      <EmptyState
        title="No review yet"
        description="The Code Reviewer runs after both developers finish. Static checks (syntax, secrets, eval, shell=True, TODOs) always execute, even in SIMULATED mode."
        icon={<ShieldCheck className="h-6 w-6" />}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Review verdict</p>
            {review?.approved ? (
              <ShieldCheck className="h-4 w-4 text-accent-green" />
            ) : (
              <ShieldX className="h-4 w-4 text-accent-red" />
            )}
          </div>
          <p className={cn("mt-2 text-xl font-semibold", review?.approved ? "text-accent-green" : "text-accent-red")}>
            {review?.approved ? "Approved" : "Blocked"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Iteration {review?.iteration ?? 0} · {formatDateTime(review?.created_at)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Findings</p>
            <ListChecks className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-xl font-semibold text-white">{findings.length}</p>
          <div className="mt-2 flex gap-1.5">
            <Badge tone="red">{counts.high} high</Badge>
            <Badge tone="amber">{counts.medium} med</Badge>
            <Badge tone="slate">{counts.low} low</Badge>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Reviewer agent</p>
            <ShieldAlert className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-xl font-semibold capitalize text-white">{reviewer?.status ?? "idle"}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            High severity findings block delivery and route back to the owning developer.
          </p>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-4">
        <Card className="xl:col-span-1">
          <div className="border-b border-white/[0.06] px-4 py-3">
            <h2 className="text-sm font-semibold text-white">Review history</h2>
          </div>
          <ul className="p-2">
            {rows.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => setSelected(item.id)}
                  className={cn(
                    "w-full rounded-xl px-3 py-2.5 text-left transition",
                    item.id === review?.id ? "bg-white/[0.07]" : "hover:bg-white/[0.03]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-slate-200">Iteration {item.iteration}</span>
                    {item.approved ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-accent-green" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-accent-red" />
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {item.findings.length} findings · {formatDateTime(item.created_at)}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <div className="space-y-4 xl:col-span-3">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">Review summary</h2>
                <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-slate-400">
                  {review?.summary || "No summary provided."}
                </p>
              </div>
              <Badge tone={review?.approved ? "green" : "red"}>
                {review?.approved ? "Delivery allowed" : "Delivery blocked"}
              </Badge>
            </div>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-white">Findings</h2>
              </div>
              <Tabs
                value={filter}
                onChange={setFilter}
                tabs={[
                  { key: "all", label: "All", count: findings.length },
                  { key: "high", label: "High", count: counts.high },
                  { key: "medium", label: "Medium", count: counts.medium },
                  { key: "low", label: "Low", count: counts.low },
                ]}
              />
            </div>
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-slate-500">
                {findings.length === 0 ? "No findings — clean review." : "No findings at this severity."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      <th className="table-head">Severity</th>
                      <th className="table-head">Category</th>
                      <th className="table-head">File</th>
                      <th className="table-head">Finding</th>
                      <th className="table-head">Owner</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((finding, index) => (
                      <tr key={`${finding.file}-${index}`}>
                        <td className="table-cell">
                          <Badge tone={severityTone(finding.severity)}>{finding.severity}</Badge>
                        </td>
                        <td className="table-cell capitalize">{finding.category}</td>
                        <td className="table-cell font-mono text-[12px] text-slate-400">{finding.file || "—"}</td>
                        <td className="table-cell">{finding.message}</td>
                        <td className="table-cell capitalize">{finding.owner}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-semibold text-white">How review routing works</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/[0.05] bg-white/[0.015] p-3">
                <p className="text-[13px] font-medium text-slate-200">Static checks (always real)</p>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                  Python syntax compilation, hardcoded-secret patterns, shell=True, eval/exec and
                  TODO/FIXME markers are detected deterministically.
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.05] bg-white/[0.015] p-3">
                <p className="text-[13px] font-medium text-slate-200">Model review</p>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                  With a live provider, the Reviewer also inspects the full codebase. In SIMULATED mode its
                  summary is a labelled template, while the static checks still apply.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
