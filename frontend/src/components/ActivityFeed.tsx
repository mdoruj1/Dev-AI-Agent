import { activityIcon } from "../lib/activity";
import { timeAgo } from "../lib/format";
import type { LedgerEvent } from "../types";
import { Badge, EmptyState, cn } from "./ui";

const AGENT_LABELS: Record<string, string> = {
  pm: "Product Manager",
  architect: "System Architect",
  planner: "Task Planner",
  frontend: "Frontend Developer",
  backend: "Backend Developer",
  reviewer: "Code Reviewer",
  approval: "Human Approval",
  tester: "Testing Engineer",
  bug_analysis: "Bug Analysis",
  system: "Orchestrator",
};

export function ActivityFeed({
  events,
  limit = 30,
  compact = false,
}: {
  events: LedgerEvent[];
  limit?: number;
  compact?: boolean;
}) {
  if (!events.length) {
    return (
      <EmptyState
        title="No activity yet"
        description="Agent events will appear here as soon as the workflow starts."
        icon={activityIcon("idle")}
      />
    );
  }
  const shown = events.slice(-limit).reverse();
  return (
    <ul className={cn("space-y-0", compact && "text-[13px]")}>
      {shown.map((event) => (
        <li key={event.id} className="flex gap-3 border-b border-white/[0.04] py-2.5 last:border-0">
          <div className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent/70" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-200">
                {AGENT_LABELS[event.agent] ?? event.agent}
              </span>
              {event.status !== "info" && event.status !== "working" && (
                <Badge
                  tone={
                    event.status === "failed" || event.status === "needs_human"
                      ? "red"
                      : event.status === "waiting_for_approval" || event.status === "warning"
                        ? "amber"
                        : event.status === "completed"
                          ? "green"
                          : "slate"
                  }
                >
                  {event.status.replaceAll("_", " ")}
                </Badge>
              )}
              <span className="ml-auto text-[11px] text-slate-500">{timeAgo(event.ts)}</span>
            </div>
            <p className="mt-0.5 break-words text-[13px] leading-relaxed text-slate-400">
              {event.message || "—"}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
