import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Inbox, Info, Loader2, XCircle } from "lucide-react";
import { statusLabel, statusTone, type Tone } from "../lib/format";

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

const toneStyles: Record<Tone, string> = {
  green: "border-accent-green/30 bg-accent-green/10 text-accent-green",
  amber: "border-accent-amber/30 bg-accent-amber/10 text-accent-amber",
  red: "border-accent-red/30 bg-accent-red/10 text-accent-red",
  violet: "border-accent/30 bg-accent/10 text-accent-soft",
  blue: "border-sky-400/30 bg-sky-400/10 text-sky-300",
  cyan: "border-accent-cyan/30 bg-accent-cyan/10 text-accent-cyan",
  slate: "border-white/10 bg-white/[0.04] text-slate-400",
};

export function Badge({
  tone = "slate",
  children,
  className,
  pulse = false,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  pulse?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
        toneStyles[tone],
        pulse && "animate-pulse-soft",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status, pulse = true }: { status: string; pulse?: boolean }) {
  return (
    <Badge tone={statusTone(status)} pulse={pulse && status === "working"}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {statusLabel(status)}
    </Badge>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  loading?: boolean;
  icon?: ReactNode;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", loading, icon, children, className, disabled, ...props },
  ref,
) {
  const variantClass =
    variant === "primary"
      ? "btn-primary"
      : variant === "ghost"
        ? "btn-ghost"
        : variant === "danger"
          ? "btn-danger"
          : variant === "success"
            ? "btn-success"
            : "btn-secondary";
  return (
    <button
      ref={ref}
      className={cn(variantClass, className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function Card({
  children,
  className,
  hover = false,
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return <div className={cn("card", hover && "card-hover", className)}>{children}</div>;
}

export function Progress({
  value,
  className,
  tone = "accent",
  showLabel = false,
}: {
  value: number;
  className?: string;
  tone?: "accent" | "green" | "red" | "amber";
  showLabel?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const bar =
    tone === "green"
      ? "from-accent-green to-emerald-300"
      : tone === "red"
        ? "from-accent-red to-rose-300"
        : tone === "amber"
          ? "from-accent-amber to-orange-300"
          : "from-accent via-[#6f8dff] to-accent-cyan";
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={cn("h-full rounded-full bg-gradient-to-r transition-all duration-500", bar)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && <span className="w-9 text-right text-[11px] text-slate-400">{clamped}%</span>}
    </div>
  );
}

export function Input({
  label,
  hint,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      <input className={cn("input", className)} {...props} />
      {hint && <span className="mt-1.5 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Textarea({
  label,
  hint,
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; hint?: string }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      <textarea className={cn("input resize-y", className)} {...props} />
      {hint && <span className="mt-1.5 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Alert({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: "info" | "warning" | "error" | "success";
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const styles = {
    info: "border-sky-400/20 bg-sky-400/[0.07] text-sky-100",
    warning: "border-accent-amber/25 bg-accent-amber/[0.07] text-amber-100",
    error: "border-accent-red/25 bg-accent-red/[0.07] text-rose-100",
    success: "border-accent-green/25 bg-accent-green/[0.07] text-emerald-100",
  }[tone];
  const Icon =
    tone === "warning" ? AlertTriangle : tone === "error" ? XCircle : tone === "success" ? CheckCircle2 : Info;
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border p-3.5 text-sm", styles)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        <div className={cn("text-[13px] leading-relaxed opacity-90", title && "mt-1")}>{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-6 py-14 text-center">
      <div className="mb-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-slate-500">
        {icon ?? <Inbox className="h-6 w-6" />}
      </div>
      <p className="font-medium text-slate-200">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-white/[0.05]", className)} />;
}

export function PageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
      <Loader2 className="h-4 w-4 animate-spin" />
      {label}…
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "violet",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon: ReactNode;
  tone?: Tone;
}) {
  return (
    <Card className="p-5" hover>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-white">{value}</p>
          {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
        </div>
        <div className={cn("rounded-xl border p-2.5", toneStyles[tone])}>{icon}</div>
      </div>
    </Card>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { key: T; label: string; count?: number }[];
  value: T;
  onChange: (key: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap gap-1 rounded-xl border border-white/[0.06] bg-white/[0.02] p-1", className)}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          onClick={() => onChange(tab.key)}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-medium transition",
            value === tab.key
              ? "bg-white/[0.08] text-white shadow-sm"
              : "text-slate-400 hover:text-slate-200",
          )}
        >
          {tab.label}
          {tab.count !== undefined && <span className="ml-1.5 text-slate-500">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-lg rounded-2xl border border-white/10 bg-ink-850 p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            {description && <p className="mt-1 text-sm text-slate-400">{description}</p>}
          </div>
          <button className="btn-ghost rounded-lg p-1.5" onClick={onClose} aria-label="Close">
            <XCircle className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4">{children}</div>
        {footer && <div className="mt-5 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function KeyValue({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/[0.04] py-2.5 last:border-0">
      <span className="text-xs text-slate-500">{label}</span>
      <span className="text-right text-sm text-slate-200">{value}</span>
    </div>
  );
}
