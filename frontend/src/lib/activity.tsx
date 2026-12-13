import type { ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  MessageSquare,
  ShieldCheck,
  XCircle,
} from "lucide-react";

/** Icon used by the activity feed and empty states for a given status. */
export function activityIcon(status: string): ReactNode {
  const className = "h-4 w-4";
  switch (status) {
    case "completed":
    case "approved":
    case "success":
      return <CheckCircle2 className={className} />;
    case "failed":
    case "rejected":
    case "needs_human":
      return <XCircle className={className} />;
    case "working":
    case "running":
      return <Loader2 className={className} />;
    case "waiting":
    case "waiting_for_approval":
    case "paused":
      return <Clock className={className} />;
    case "warning":
      return <AlertTriangle className={className} />;
    case "review":
      return <ShieldCheck className={className} />;
    case "feedback":
      return <MessageSquare className={className} />;
    case "idle":
    default:
      return <Circle className={className} />;
  }
}
