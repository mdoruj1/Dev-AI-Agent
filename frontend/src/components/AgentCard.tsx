import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  MessageSquare,
  Play,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { agentOutputText, formatDuration, statusLabel } from "../lib/format";
import type { AgentState } from "../types";
import { Badge, Card, Progress, StatusBadge, cn } from "./ui";

export const AGENT_ICONS: Record<string, LucideIcon> = {
  pm: MessageSquare,
  architect: ShieldCheck,
  frontend: Play,
  backend: Activity,
  reviewer: CheckCircle2,
  tester: AlertTriangle,
};

const STATUS_ICONS: Record<string, LucideIcon> = {
  idle: Circle,
  queued: Clock,
  working: Loader2,
  completed: CheckCircle2,
  failed: XCircle,
  cancelled: XCircle,
  waiting_for_approval: Clock,
};

export function AgentCard({ agent }: { agent: AgentState }) {
  const Icon = AGENT_ICONS[agent.key] ?? Activity;
  const StatusIcon = STATUS_ICONS[agent.status] ?? Circle;
  const working = agent.status === "working";
  return (
    <Card
      className={cn(
        "relative overflow-hidden p-4 transition",
        working && "border-accent/40 shadow-glow",
        agent.status === "failed" && "border-accent-red/30",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={cn(
              "rounded-xl border p-2",
              working
                ? "border-accent/40 bg-accent/15 text-accent-soft"
                : "border-white/10 bg-white/[0.03] text-slate-400",
            )}
          >
            <Icon className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-medium text-white">{agent.name}</p>
            <p className="text-[11px] text-slate-500">{agent.role}</p>
          </div>
        </div>
        <StatusBadge status={agent.status} />
      </div>

      <div className="mt-3 space-y-2">
        <Progress
          value={agent.progress}
          showLabel
          tone={agent.status === "failed" ? "red" : agent.status === "completed" ? "green" : "accent"}
        />
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {formatDuration(agent.duration_ms)}
          </span>
          <span className="truncate pl-2 text-right">{agent.task || statusLabel(agent.status)}</span>
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-white/[0.05] bg-black/20 p-2.5">
        <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500">
          <StatusIcon className={cn("h-3 w-3", working && "animate-spin")} />
          Latest output
        </p>
        <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-slate-400">
          {agent.error ? agent.error : agentOutputText(agent.output)}
        </p>
      </div>
      {agent.status === "waiting_for_approval" && (
        <Badge tone="amber" className="mt-2">
          Waiting for your approval
        </Badge>
      )}
    </Card>
  );
}
