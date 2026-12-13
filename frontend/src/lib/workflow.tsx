import {
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Code2,
  Cpu,
  FlaskConical,
  Loader2,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import type { AgentState, ProjectStatus } from "../types";
import { cn } from "../components/ui";

function stepTone(status: string): string {
  if (status === "completed") return "border-accent-green/40 bg-accent-green/10 text-accent-green";
  if (status === "working") return "border-accent/50 bg-accent/15 text-accent-soft shadow-glow";
  if (status === "waiting_for_approval" || status === "waiting")
    return "border-accent-amber/40 bg-accent-amber/10 text-accent-amber";
  if (status === "failed") return "border-accent-red/40 bg-accent-red/10 text-accent-red";
  return "border-white/10 bg-white/[0.02] text-slate-500";
}

function combined(agents: AgentState[], keys: string[]): string {
  const selected = agents.filter((agent) => keys.includes(agent.key));
  if (selected.some((agent) => agent.status === "working")) return "working";
  if (selected.some((agent) => agent.status === "waiting_for_approval")) return "waiting_for_approval";
  if (selected.length && selected.every((agent) => agent.status === "completed")) return "completed";
  if (selected.some((agent) => agent.status === "failed")) return "failed";
  return selected.length ? "queued" : "pending";
}

export function Workflow({
  agents,
  projectStatus,
  compact = false,
}: {
  agents: AgentState[];
  projectStatus: ProjectStatus;
  compact?: boolean;
}) {
  const get = (key: string) => agents.find((agent) => agent.key === key)?.status ?? "pending";
  const tester = get("tester");
  const approvalStatus =
    projectStatus === "waiting_for_approval"
      ? "waiting"
      : tester !== "pending" && tester !== "queued"
        ? "completed"
        : get("reviewer") === "completed"
          ? "working"
          : "pending";

  const steps = [
    { label: "Product", detail: "PRD & backlog", status: get("pm"), icon: ClipboardList },
    { label: "Architect", detail: "Stack & APIs", status: get("architect"), icon: Cpu },
    { label: "Developers", detail: "Frontend + backend", status: combined(agents, ["frontend", "backend"]), icon: Code2 },
    { label: "Code Review", detail: "Quality & security", status: get("reviewer"), icon: ShieldCheck },
    { label: "Approval", detail: "Human gate", status: approvalStatus, icon: UserCheck },
    { label: "Testing", detail: "pytest & repair", status: tester, icon: FlaskConical },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
        {steps.map((step, index) => (
          <div key={step.label} className="flex flex-1 items-center gap-2 lg:flex-col">
            <div
              className={cn(
                "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 transition",
                stepTone(step.status),
              )}
            >
              <div className="relative">
                {step.status === "completed" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : step.status === "working" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <step.icon className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">{step.label}</p>
                {!compact && <p className="truncate text-[10px] opacity-70">{step.detail}</p>}
              </div>
            </div>
            {index < steps.length - 1 && (
              <>
                <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-600 lg:block" />
                <ArrowDown className="h-3 w-3 shrink-0 text-slate-600 lg:hidden" />
              </>
            )}
          </div>
        ))}
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <RotateCcw className="h-3 w-3" />
        A failing test or blocking review routes back to the owning developer, up to the configured repair limit.
      </p>
    </div>
  );
}

export function WorkflowMini({ status }: { status: string }) {
  const stages = ["pm", "architect", "frontend", "backend", "reviewer", "tester"];
  return (
    <div className="flex items-center gap-1">
      {stages.map((stage) => (
        <span
          key={stage}
          className={cn(
            "h-1.5 flex-1 rounded-full",
            status === "completed"
              ? "bg-accent-green/70"
              : status === "failed" || status === "needs_human"
                ? "bg-accent-red/60"
                : "bg-accent/50",
          )}
        />
      ))}
    </div>
  );
}
