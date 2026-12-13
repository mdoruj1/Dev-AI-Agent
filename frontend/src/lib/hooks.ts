import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, eventsUrl } from "../api";
import type { AgentsResponse, LedgerEvent, ProjectDetail } from "../types";
import { isActive } from "./format";

export function useProjectQuery(id: number) {
  return useQuery({
    queryKey: ["project", id],
    queryFn: () => api.project(id),
    enabled: Number.isFinite(id),
    refetchInterval: (query) => (isActive(query.state.data?.status ?? "") ? 2500 : false),
  });
}

export function useAgentsQuery(id: number, active: boolean) {
  return useQuery({
    queryKey: ["agents", id],
    queryFn: () => api.agents(id),
    enabled: Number.isFinite(id),
    refetchInterval: active ? 2000 : false,
  });
}

function mergeEvents(previous: LedgerEvent[], incoming: LedgerEvent[]): LedgerEvent[] {
  const byId = new Map<number, LedgerEvent>();
  for (const event of [...previous, ...incoming]) {
    if (event && typeof event.id === "number") byId.set(event.id, event);
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * Live event feed: seeds from the REST log endpoint and then stays in sync with
 * the SSE stream. Falls back to polling automatically if SSE is unavailable.
 */
export function useLiveEvents(pid: number, active: boolean) {
  const [events, setEvents] = useState<LedgerEvent[]>([]);

  const logs = useQuery({
    queryKey: ["logs", pid],
    queryFn: () => api.logs(pid),
    enabled: Number.isFinite(pid),
    refetchInterval: active ? 4000 : false,
  });

  useEffect(() => {
    if (logs.data?.length) setEvents((prev) => mergeEvents(prev, logs.data));
  }, [logs.data]);

  useEffect(() => {
    if (!Number.isFinite(pid)) return;
    let source: EventSource | null = null;
    try {
      source = new EventSource(eventsUrl(pid));
      source.onmessage = (message) => {
        try {
          const event = JSON.parse(message.data) as LedgerEvent;
          setEvents((prev) => mergeEvents(prev, [event]));
        } catch {
          /* ignore malformed frames / heartbeats */
        }
      };
    } catch {
      source = null;
    }
    return () => {
      source?.close();
    };
  }, [pid]);

  const clear = useCallback(() => setEvents([]), []);
  return { events, clear };
}

export type ProjectContextValue = {
  pid: number;
  project: ProjectDetail;
  agents: AgentsResponse;
  events: LedgerEvent[];
  active: boolean;
  refresh: () => void;
};
