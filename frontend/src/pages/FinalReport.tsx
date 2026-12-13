import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Download,
  FileText,
  FlaskConical,
  Gauge,
  Sparkles,
} from "lucide-react";
import { api, downloadUrl } from "../api";
import { Markdown } from "../components/Markdown";
import { Badge, Card, EmptyState, PageLoader } from "../components/ui";
import { formatDateTime, formatPercent } from "../lib/format";
import type { ProjectContextValue } from "../lib/hooks";

export function FinalReportPage() {
  const { pid, project } = useOutletContext<ProjectContextValue>();
  const [copied, setCopied] = useState(false);

  const report = useQuery({
    queryKey: ["report", pid],
    queryFn: () => api.report(pid),
    retry: false,
  });

  if (report.isLoading) return <PageLoader label="Loading report" />;

  if (report.isError) {
    return (
      <div className="space-y-4">
        <EmptyState
          title="The final report is not ready"
          description={
            project.status === "completed"
              ? "The workflow completed but the report file is missing. Check the project explorer."
              : "The report is written by the finalization step after tests pass and the review is approved."
          }
          icon={<FileText className="h-6 w-6" />}
        />
        {project.status === "completed" && (
          <div className="text-center">
            <a className="btn-secondary" href={downloadUrl(pid)}>
              <Download className="h-4 w-4" />
              Download project ZIP
            </a>
          </div>
        )}
      </div>
    );
  }

  const markdown = report.data?.markdown ?? "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <FileText className="h-4 w-4 text-accent-soft" />
            Delivery report
          </h2>
          <p className="text-xs text-slate-500">
            Generated {formatDateTime(project.completed_at)} · Markdown source stored in{" "}
            <code>docs/REPORT.md</code>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={copy}>
            {copied ? <Check className="h-4 w-4 text-accent-green" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy Markdown"}
          </button>
          <a className="btn-primary" href={downloadUrl(pid)}>
            <Download className="h-4 w-4" />
            Download ZIP
          </a>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500">Tests</p>
          <p className="mt-2 text-xl font-semibold text-white">
            {project.tests ? `${project.tests.passed} passed` : "—"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {project.tests
              ? `${project.tests.failed + project.tests.errors} failed/errors`
              : "No test run recorded"}
          </p>
        </Card>
        <Card className="p-4">
          <p className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-500">
            Coverage <Gauge className="h-3.5 w-3.5" />
          </p>
          <p className="mt-2 text-xl font-semibold text-white">{formatPercent(project.tests?.coverage ?? null)}</p>
          <p className="mt-1 text-[11px] text-slate-500">Measured by pytest-cov</p>
        </Card>
        <Card className="p-4">
          <p className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-500">
            Review <FlaskConical className="h-3.5 w-3.5" />
          </p>
          <p className="mt-2 text-xl font-semibold text-white">
            {project.review ? (project.review.approved ? "Approved" : "Blocked") : "—"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {project.review ? `${project.review.findings} findings` : "No review recorded"}
          </p>
        </Card>
        <Card className="p-4">
          <p className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-500">
            Delivery <Sparkles className="h-3.5 w-3.5" />
          </p>
          <p className="mt-2 text-xl font-semibold text-white">{project.files} files</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {project.tasks_done}/{project.tasks_total} tasks done · run #{project.run_no}
          </p>
        </Card>
      </div>

      <Card className="p-5 sm:p-7">
        {project.simulated && (
          <div className="mb-5">
            <Badge tone="amber">SIMULATED run — agent deliverables are templates, pipeline is real</Badge>
          </div>
        )}
        <Markdown content={markdown} />
      </Card>
    </div>
  );
}
