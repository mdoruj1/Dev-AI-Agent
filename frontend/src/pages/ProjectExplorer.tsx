import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  Folder,
  GitCommit,
  RefreshCw,
  Search,
} from "lucide-react";
import { api, downloadUrl } from "../api";
import {
  Badge,
  Card,
  EmptyState,
  PageLoader,
  cn,
} from "../components/ui";
import { formatBytes, formatDateTime, groupFiles } from "../lib/format";
import type { ProjectContextValue } from "../lib/hooks";

export function ProjectExplorerPage() {
  const { pid, project, active } = useOutletContext<ProjectContextValue>();
  const files = useQuery({
    queryKey: ["files", pid],
    queryFn: () => api.files(pid),
    refetchInterval: active ? 6000 : false,
  });

  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState(false);

  const entries = files.data?.files ?? [];
  const groups = useMemo(() => groupFiles(entries), [entries]);
  const selectedEntry = entries.find((entry) => entry.path === selected);

  useEffect(() => {
    if (entries.length && !entries.some((entry) => entry.path === selected)) {
      setSelected(entries[0].path);
    }
  }, [entries, selected]);

  const content = useQuery({
    queryKey: ["file", pid, selected],
    queryFn: () => api.file(pid, selected as string),
    enabled: Boolean(selected),
    refetchInterval: active ? 8000 : false,
  });

  if (files.isLoading) return <PageLoader label="Loading workspace" />;

  if (files.isError) {
    return <Card className="p-5 text-sm text-accent-red">{files.error.message}</Card>;
  }

  if (!entries.length) {
    const isEarly = ["created", "running", "paused", "waiting_for_approval"].includes(project.status);
    return (
      <EmptyState
        title={isEarly ? "No files yet" : "Workspace is empty"}
        description={
          isEarly
            ? "Files appear as the developers deliver them into the Git workspace."
            : "The agents did not produce any files. Check the activity feed for rejected paths."
        }
        icon={<FileCode2 className="h-6 w-6" />}
      />
    );
  }

  const filteredGroups = Object.entries(groups)
    .map(([folder, paths]) => [
      folder,
      paths.filter((path) => path.toLowerCase().includes(filter.toLowerCase())),
    ] as const)
    .filter(([, paths]) => paths.length > 0);

  const copy = async () => {
    if (!content.data?.content) return;
    try {
      await navigator.clipboard.writeText(content.data.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be unavailable (insecure origin) */
    }
  };

  const commits = files.data?.git ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Project explorer</h2>
          <p className="text-xs text-slate-500">
            {entries.length} files · {commits.length} commits · workspace{" "}
            <span className="font-mono">{files.data?.root}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={() => void files.refetch()}>
            <RefreshCw className={cn("h-4 w-4", files.isFetching && "animate-spin")} />
            Refresh
          </button>
          <a className="btn-primary" href={downloadUrl(pid)}>
            <Download className="h-4 w-4" />
            Export ZIP
          </a>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
        <Card className="flex max-h-[680px] flex-col overflow-hidden">
          <div className="border-b border-white/[0.06] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                className="input pl-9 text-[13px]"
                placeholder="Filter files"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                aria-label="Filter files"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {filteredGroups.map(([folder, paths]) => (
              <div key={folder} className="mb-2">
                <p className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <Folder className="h-3 w-3" />
                  {folder === "root" ? "root" : folder}
                </p>
                <ul className="space-y-0.5">
                  {paths.map((path) => (
                    <li key={path}>
                      <button
                        onClick={() => setSelected(path)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition",
                          selected === path
                            ? "bg-accent/15 text-white"
                            : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200",
                        )}
                        title={path}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 opacity-60" />
                        <span className="truncate">{path.split("/").slice(1).join("/") || path}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {filteredGroups.length === 0 && (
              <p className="p-3 text-center text-[13px] text-slate-500">No files match “{filter}”.</p>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-[12.5px] text-slate-200">{selected ?? "Select a file"}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {selectedEntry
                    ? `${formatBytes(selectedEntry.size)} · ${
                        selectedEntry.role ? `${selectedEntry.role} agent` : "workspace"
                      } · ${formatDateTime(selectedEntry.updated_at)}`
                    : "Choose a file from the tree"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selectedEntry?.role && <Badge tone="violet">{selectedEntry.role}</Badge>}
                <button className="btn-ghost rounded-lg px-2 py-1.5" onClick={copy} disabled={!content.data}>
                  {copied ? <Check className="h-4 w-4 text-accent-green" /> : <Copy className="h-4 w-4" />}
                  <span className="text-xs">{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>
            <div className="bg-black/20">
              {content.isLoading ? (
                <div className="p-8 text-center text-sm text-slate-500">Loading file…</div>
              ) : content.isError ? (
                <div className="p-8 text-center text-sm text-accent-red">{content.error.message}</div>
              ) : (
                <pre className="code-block max-h-[520px] whitespace-pre-wrap">{content.data?.content ?? ""}</pre>
              )}
            </div>
          </Card>

          <Card>
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
              <p className="text-sm font-semibold text-white">Commit history</p>
              <GitCommit className="h-4 w-4 text-slate-500" />
            </div>
            {commits.length === 0 ? (
              <p className="p-4 text-[13px] text-slate-500">No commits yet.</p>
            ) : (
              <ol className="max-h-[300px] overflow-y-auto px-4 py-2">
                {commits.map((commit) => (
                  <li key={commit.sha} className="flex gap-3 border-b border-white/[0.04] py-2.5 last:border-0">
                    <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent/70" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] text-slate-300">{commit.message}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        <span className="font-mono text-accent-soft">{commit.sha}</span> · {commit.author} ·{" "}
                        {formatDateTime(commit.ts)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
