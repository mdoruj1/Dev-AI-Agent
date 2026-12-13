import { Link } from "react-router-dom";
import { Compass, Home } from "lucide-react";

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-slate-500">
        <Compass className="h-8 w-8" />
      </div>
      <p className="mt-5 text-5xl font-semibold tracking-tight text-white">404</p>
      <h1 className="mt-2 text-lg font-medium text-slate-200">This route does not exist</h1>
      <p className="mt-1 max-w-md text-sm text-slate-500">
        The page may have moved, or the project link is incomplete.
      </p>
      <Link to="/" className="btn-primary mt-6">
        <Home className="h-4 w-4" />
        Back to dashboard
      </Link>
    </div>
  );
}
