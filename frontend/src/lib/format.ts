export type Tone = "green" | "amber" | "red" | "violet" | "blue" | "slate" | "cyan";

const STATUS_LABELS: Record<string, string> = {
  created: "Created",
  running: "Running",
  paused: "Paused",
  waiting_for_approval: "Awaiting approval",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  needs_human: "Needs human",
  idle: "Idle",
  queued: "Queued",
  working: "Working",
  "": "Idle",
};

const STATUS_TONES: Record<string, Tone> = {
  created: "slate",
  running: "blue",
  paused: "amber",
  waiting_for_approval: "amber",
  completed: "green",
  failed: "red",
  cancelled: "slate",
  needs_human: "red",
  idle: "slate",
  queued: "slate",
  working: "blue",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replaceAll("_", " ");
}

export function statusTone(status: string): Tone {
  return STATUS_TONES[status] ?? "slate";
}

export function isActive(status: string): boolean {
  return ["running", "paused", "waiting_for_approval"].includes(status);
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Math.max(0, Date.now() - then);
  if (diff < 10_000) return "just now";
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value.toFixed(1)}%`;
}

export function groupFiles(files: { path: string }[]): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  for (const file of files) {
    const parts = file.path.split("/");
    const folder = parts.length > 1 ? parts[0] : "root";
    (groups[folder] ??= []).push(file.path);
  }
  return groups;
}

export function agentOutputText(output: Record<string, unknown> | null): string {
  if (!output) return "No output yet";
  if (typeof output.summary === "string") return output.summary;
  if (typeof output.overview === "string") return output.overview;
  if (typeof output.message === "string") return output.message;
  if (Array.isArray(output.files)) return `${output.files.length} file(s) written`;
  if (Array.isArray(output.endpoints)) return `${output.endpoints.length} API endpoints`;
  if (typeof output.approved === "boolean") {
    return output.approved ? "Review approved" : "Review blocked";
  }
  if (typeof output.passed === "number") {
    return `${output.passed} passed · ${output.failed ?? 0} failed`;
  }
  if (typeof output.tasks === "number") return `${output.tasks} tasks planned`;
  return Object.keys(output).slice(0, 3).join(", ") || "Completed";
}
