import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DashboardPage } from "./Dashboard";

vi.mock("../api", () => ({
  api: {
    stats: vi.fn().mockResolvedValue({
      totals: {
        projects: 3,
        active: 1,
        completed: 2,
        failed: 0,
        cancelled: 0,
        agent_executions: 24,
        tests_passed: 15,
        tests_failed: 0,
        success_rate: 100,
        avg_coverage: 87.5,
      },
      recent_projects: [],
      recent_events: [
        {
          id: 1,
          ts: new Date().toISOString(),
          project_id: 1,
          project_name: "Issue tracker",
          agent: "system",
          status: "completed",
          message: "Workflow finished",
          data: null,
        },
      ],
      provider: { provider: "mock", model: "template", simulated: true },
    }),
    projects: vi.fn().mockResolvedValue([
      {
        id: 1,
        name: "Issue tracker",
        status: "completed",
        simulated: true,
        iteration: 1,
        run_no: 1,
        progress: 100,
        current_node: "",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
        files: 8,
        tasks_done: 2,
        tasks_total: 2,
        tests: { passed: 5, failed: 0, errors: 0, coverage: 87.5, isolated: false },
        review: { approved: true, findings: 0 },
      },
    ]),
  },
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardPage", () => {
  it("shows aggregate statistics and the simulated-mode warning", async () => {
    renderPage();
    expect((await screen.findAllByText("100%")).length).toBeGreaterThan(0);
    expect(await screen.findByText("15/15")).toBeInTheDocument();
    expect(await screen.findByText("87.5%")).toBeInTheDocument();
    expect(screen.getByText("SIMULATED development mode")).toBeInTheDocument();
    expect(screen.getByText("Issue tracker")).toBeInTheDocument();
  });
});
