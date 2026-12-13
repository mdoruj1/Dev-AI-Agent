import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bot,
  Github,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import { Badge, cn } from "./ui";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/projects/new", label: "New Project", icon: PlusCircle, end: false },
];

function ProviderBadge() {
  const { data } = useQuery({
    queryKey: ["config"],
    queryFn: api.config,
    staleTime: 60_000,
  });
  if (!data) return null;
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
      <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
        <Sparkles className="h-3.5 w-3.5" />
        AI provider
      </div>
      <p className="mt-1.5 truncate text-sm font-medium text-slate-200" title={data.model}>
        {data.provider} · {data.model}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {data.simulated ? (
          <Badge tone="amber">SIMULATED</Badge>
        ) : (
          <Badge tone="green">Live model</Badge>
        )}
        <Badge tone={data.isolated ? "green" : "slate"}>
          {data.isolated ? "Isolated" : "Host execution"}
        </Badge>
      </div>
    </div>
  );
}

export function AppShell() {
  const { user, logout, authRequired } = useAuth();
  const [open, setOpen] = useState(false);

  const navigation = (
    <nav className="space-y-1">
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
              isActive
                ? "border border-accent/25 bg-accent/10 text-white"
                : "border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-100",
            )
          }
        >
          <item.icon className="h-4 w-4" />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );

  const sidebar = (
    <div className="flex h-full flex-col gap-6 p-4">
      <Link to="/" className="flex items-center gap-3 px-1" onClick={() => setOpen(false)}>
        <div className="rounded-xl border border-accent/30 bg-accent/15 p-2 text-accent-soft shadow-glow">
          <Bot className="h-5 w-5" />
        </div>
        <div>
          <p className="text-sm font-semibold tracking-tight text-white">DevTeam AI</p>
          <p className="text-[11px] text-slate-500">Autonomous engineering</p>
        </div>
      </Link>

      {navigation}

      <div className="mt-auto space-y-3">
        <ProviderBadge />
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5">
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-slate-400">
            <UserRound className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-slate-200">
              {user?.name || (authRequired ? "Not signed in" : "Local mode")}
            </p>
            <p className="truncate text-[11px] text-slate-500">{user?.email || "No account required"}</p>
          </div>
          {user && (
            <button
              onClick={logout}
              className="btn-ghost rounded-lg p-1.5"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-white/[0.06] bg-ink-950/80 backdrop-blur lg:block">
        {sidebar}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r border-white/10 bg-ink-950">
            <button
              className="absolute right-3 top-3 z-10 rounded-lg p-2 text-slate-400 hover:bg-white/[0.06]"
              onClick={() => setOpen(false)}
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-white/[0.06] bg-ink-950/70 px-4 py-3 backdrop-blur lg:hidden">
          <button
            className="btn-ghost rounded-lg p-2"
            onClick={() => setOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold text-white">
            <Bot className="h-4 w-4 text-accent-soft" />
            DevTeam AI
          </Link>
        </header>

        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>

        <footer className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 pb-8 text-[11px] text-slate-600 sm:px-6 lg:px-8">
          <span>DevTeam AI · six agents, one workflow</span>
          <span className="inline-flex items-center gap-1.5">
            <Github className="h-3 w-3" />
            Generated projects are real Git repositories
          </span>
        </footer>
      </div>
    </div>
  );
}
