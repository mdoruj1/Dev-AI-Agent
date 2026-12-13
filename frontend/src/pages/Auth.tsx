import { useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ArrowRight, Bot, KeyRound, Loader2, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "../AuthContext";
import { Alert, Badge, Button, Input } from "../components/ui";

function AuthShell({ title, subtitle, children, footer }: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-10 px-4 py-10 lg:grid-cols-2">
      <div className="hidden lg:block">
        <div className="inline-flex items-center gap-3">
          <div className="rounded-2xl border border-accent/30 bg-accent/15 p-3 text-accent-soft shadow-glow">
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <p className="text-lg font-semibold tracking-tight text-white">DevTeam AI</p>
            <p className="text-xs text-slate-500">Six agents, one workflow</p>
          </div>
        </div>
        <h2 className="mt-8 text-3xl font-semibold leading-tight tracking-tight text-white">
          From requirements to a tested, committed project.
        </h2>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-400">
          A Product Manager, Architect, Frontend and Backend Developer, Reviewer and Tester work
          through a LangGraph workflow. You stay in control at the approval gate.
        </p>
        <ul className="mt-8 space-y-3 text-sm text-slate-400">
          {[
            "Real files, real Git history, real pytest runs",
            "Parallel development with review and repair loops",
            "Streaming activity and full audit trail",
          ].map((item) => (
            <li key={item} className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-accent-green" />
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div className="card w-full p-6 sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        <p className="mt-1.5 text-sm text-slate-400">{subtitle}</p>
        <div className="mt-6">{children}</div>
        <div className="mt-6 border-t border-white/[0.06] pt-4 text-sm text-slate-500">{footer}</div>
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex min-h-screen items-center justify-center gap-3 text-sm text-slate-500">
      <Loader2 className="h-4 w-4 animate-spin" />
      Checking your session…
    </div>
  );
}

export function LoginPage() {
  const { user, authRequired, demo, login, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(demo?.email ?? "");
  const [password, setPassword] = useState(demo?.password ?? "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (loading) return <Spinner />;
  if (user && authRequired) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await login(email, password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthShell
      title="Sign in"
      subtitle="Access your projects and the approval queue."
      footer={
        <>
          No account yet?{" "}
          <Link to="/register" className="link">
            Create one
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={submit}>
        {!authRequired && (
          <Alert tone="info" title="Open local mode">
            Authentication is disabled on this server. You can sign in with an existing account or{" "}
            <Link to="/" className="link">
              continue without signing in
            </Link>
            .
          </Alert>
        )}
        {demo && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-accent/20 bg-accent/[0.06] px-3 py-2.5 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5" />
              Demo account
            </span>
            <button
              type="button"
              className="link text-xs"
              onClick={() => {
                setEmail(demo.email);
                setPassword(demo.password);
              }}
            >
              Fill credentials
            </button>
          </div>
        )}
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          placeholder="••••••••"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" variant="primary" className="w-full" loading={pending} icon={<ArrowRight className="h-4 w-4" />}>
          Sign in
        </Button>
        {!authRequired && (
          <Button type="button" variant="ghost" className="w-full" onClick={() => navigate("/")}>
            Continue without an account
          </Button>
        )}
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { user, authRequired, register, loading } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (loading) return <Spinner />;
  if (user && authRequired) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setPending(true);
    setError("");
    try {
      await register(email, password, name);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthShell
      title="Create account"
      subtitle="Keep your projects, approvals and reports separate."
      footer={
        <>
          Already registered?{" "}
          <Link to="/login" className="link">
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={submit}>
        <Input
          label="Name"
          autoComplete="name"
          placeholder="Ada Lovelace"
          value={name}
          onChange={(event) => setName(event.target.value)}
          hint="Optional; defaults to your email handle."
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          minLength={6}
          placeholder="At least 6 characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Input
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          required
          minLength={6}
          placeholder="Repeat your password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" variant="primary" className="w-full" loading={pending} icon={<UserRound className="h-4 w-4" />}>
          Create account
        </Button>
        <div className="flex items-center justify-center">
          <Badge tone="slate">Passwords are hashed with PBKDF2-SHA256</Badge>
        </div>
      </form>
    </AuthShell>
  );
}
