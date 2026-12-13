import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  FileText,
  Lightbulb,
  Plus,
  Rocket,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import { Alert, Badge, Button, Card, Input, Textarea } from "../components/ui";
import { formatBytes } from "../lib/format";

const DEFAULT_PREFS = [
  { key: "frontend", value: "React + TypeScript + Vite" },
  { key: "backend", value: "FastAPI (Python)" },
  { key: "database", value: "SQLite" },
  { key: "testing", value: "pytest + FastAPI TestClient" },
];

const ACCEPTED = ".txt,.md,.markdown,.json,.csv,.yaml,.yml,.log";

export function NewProjectPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);

  const config = useQuery({ queryKey: ["config"], queryFn: api.config, staleTime: 60_000 });

  const [name, setName] = useState("");
  const [requirements, setRequirements] = useState("");
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [customKey, setCustomKey] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [startNow, setStartNow] = useState(true);
  const [pending, setPending] = useState(false);
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    setFiles((current) => [...current, ...Array.from(incoming)].slice(0, 5));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setPending(true);
    let projectId = createdId;
    try {
      if (!projectId) {
        const project = await api.createProject({
          name,
          requirements,
          tech_preferences: Object.fromEntries(
            prefs.filter((pref) => pref.key.trim() && pref.value.trim()).map((pref) => [pref.key.trim(), pref.value.trim()]),
          ),
        });
        projectId = project.id;
        setCreatedId(project.id);
      }
      if (projectId === null) throw new Error("Project creation failed");
      if (files.length) {
        await api.upload(projectId, files);
      }
      if (startNow) {
        await api.start(projectId);
      }
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      await queryClient.invalidateQueries({ queryKey: ["stats"] });
      navigate(`/projects/${projectId}/workspace`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not create the project";
      setError(
        projectId
          ? `${message} — the project already exists as #${projectId}. Fix the issue and continue.`
          : message,
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Kick-off</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">New project</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-400">
          Describe the product you want. The Product Manager turns this into a PRD, the Architect picks a
          stack, and the developers build it — with a human approval before tests execute.
        </p>
      </div>

      {config.data?.simulated && (
        <Alert tone="warning" title="SIMULATED development mode">
          No AI key is configured, so agent deliverables will be produced by deterministic development-mode
          templates. Everything is labelled SIMULATED. Git commits, code review checks and pytest runs are
          real.
        </Alert>
      )}

      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="p-5 sm:p-6">
            <div className="mb-5 flex items-center gap-2.5">
              <div className="rounded-xl border border-accent/25 bg-accent/10 p-2 text-accent-soft">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">Project brief</h2>
                <p className="text-xs text-slate-500">Be specific about behaviour and constraints.</p>
              </div>
            </div>

            <div className="space-y-4">
              <Input
                label="Project name"
                required
                minLength={2}
                maxLength={200}
                placeholder="Issue tracker for small teams"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <Textarea
                label="Requirements"
                required
                minLength={10}
                maxLength={50_000}
                rows={10}
                placeholder={
                  "Build a small issue tracker.\n\nUsers can create, list, update and close issues.\nEach issue has a title, description, status and priority.\nInclude validation, clear API errors and automated tests."
                }
                value={requirements}
                onChange={(event) => setRequirements(event.target.value)}
                hint={`${requirements.length.toLocaleString()} / 50,000 characters`}
              />
              <div className="flex items-start gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[12px] text-slate-400">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-amber" />
                Include acceptance criteria when you have them — the Testing agent writes pytest coverage
                for them. Attach a spec below to add extra context.
              </div>
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl border border-accent/25 bg-accent/10 p-2 text-accent-soft">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-white">Technology preferences</h2>
                  <p className="text-xs text-slate-500">Optional hints for the Architect.</p>
                </div>
              </div>
              <Badge tone="slate">{prefs.length} preferences</Badge>
            </div>

            <div className="space-y-2">
              {prefs.map((pref, index) => (
                <div key={`${pref.key}-${index}`} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    className="input sm:w-40"
                    placeholder="category"
                    value={pref.key}
                    onChange={(event) =>
                      setPrefs((current) =>
                        current.map((item, i) => (i === index ? { ...item, key: event.target.value } : item)),
                      )
                    }
                    aria-label={`Preference ${index + 1} category`}
                  />
                  <input
                    className="input flex-1"
                    placeholder="value"
                    value={pref.value}
                    onChange={(event) =>
                      setPrefs((current) =>
                        current.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)),
                      )
                    }
                    aria-label={`Preference ${index + 1} value`}
                  />
                  <button
                    type="button"
                    className="btn-ghost justify-center rounded-xl border border-white/10"
                    onClick={() => setPrefs((current) => current.filter((_, i) => i !== index))}
                    aria-label={`Remove preference ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                className="input sm:w-40"
                placeholder="new category"
                value={customKey}
                onChange={(event) => setCustomKey(event.target.value)}
                aria-label="New preference category"
              />
              <Button
                type="button"
                icon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setPrefs((current) => [...current, { key: customKey || "custom", value: "" }]);
                  setCustomKey("");
                }}
              >
                Add preference
              </Button>
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="rounded-xl border border-accent/25 bg-accent/10 p-2 text-accent-soft">
                <Upload className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">Attachments</h2>
                <p className="text-xs text-slate-500">
                  Text documents only · up to 5 files · {config.data ? `${config.data.version}` : "v1.0.0"}
                </p>
              </div>
            </div>

            <input
              ref={fileInput}
              type="file"
              className="hidden"
              multiple
              accept={ACCEPTED}
              onChange={(event) => {
                addFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-4 py-8 text-center text-sm text-slate-400 transition hover:border-accent/30 hover:text-slate-200"
            >
              <Upload className="h-5 w-5" />
              Add a spec, notes or sample data
              <span className="text-[11px] text-slate-600">.txt, .md, .json, .csv, .yaml, .log</span>
            </button>

            {files.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {files.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="chip">
                    <FileText className="h-3.5 w-3.5" />
                    <span className="max-w-[220px] truncate">{file.name}</span>
                    <span className="text-slate-500">{formatBytes(file.size)}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                      aria-label={`Remove ${file.name}`}
                      className="text-slate-500 hover:text-accent-red"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-white">Launch</h2>
            <p className="mt-1 text-xs text-slate-500">The workflow starts immediately in the background.</p>

            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-white/20 bg-ink-900 text-accent focus:ring-accent/30"
                checked={startNow}
                onChange={(event) => setStartNow(event.target.checked)}
              />
              <span>
                <span className="block text-sm text-slate-200">Start the workflow now</span>
                <span className="block text-[11px] text-slate-500">
                  Uncheck to create the project and start it later.
                </span>
              </span>
            </label>

            <div className="mt-4 space-y-2 text-[12px] text-slate-500">
              <p className="flex items-center justify-between gap-2">
                <span>AI provider</span>
                <span className="text-slate-300">{config.data?.provider ?? "…"}</span>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Approval gate</span>
                <span className="text-slate-300">
                  {config.data?.require_approval ? "Required" : "Disabled"}
                </span>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Isolation</span>
                <span className="text-slate-300">{config.data?.isolation ?? "…"}</span>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Repair limit</span>
                <span className="text-slate-300">{config.data?.max_repairs ?? 3}</span>
              </p>
            </div>

            {error && (
              <div className="mt-4">
                <Alert tone="error" title="Could not continue">
                  {error}
                </Alert>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              className="mt-5 w-full"
              loading={pending}
              icon={<Rocket className="h-4 w-4" />}
            >
              {createdId ? "Continue to project" : startNow ? "Create & start" : "Create project"}
            </Button>
            {createdId && (
              <Button
                type="button"
                variant="ghost"
                className="mt-2 w-full"
                icon={<ArrowRight className="h-4 w-4" />}
                onClick={() => navigate(`/projects/${createdId}/workspace`)}
              >
                Open project #{createdId}
              </Button>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-semibold text-white">What happens next</h3>
            <ol className="mt-3 space-y-3">
              {[
                "PM writes the PRD and backlog",
                "Architect defines stack, APIs and schema",
                "Frontend & backend build in parallel",
                "Reviewer runs static checks and review",
                "You approve execution",
                "Tester runs pytest and repairs failures",
              ].map((step, index) => (
                <li key={step} className="flex gap-2.5 text-[12px] leading-relaxed text-slate-400">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[10px] text-slate-400">
                    {index + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </form>
    </div>
  );
}
