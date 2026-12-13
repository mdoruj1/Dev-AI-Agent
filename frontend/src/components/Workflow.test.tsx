import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Workflow } from "../lib/workflow";
import type { AgentState } from "../types";

function agent(key: string, status: AgentState["status"]): AgentState {
  return {
    key,
    name: key,
    role: `${key} role`,
    description: "",
    status,
    progress: status === "completed" ? 100 : 40,
    task: "",
    duration_ms: null,
    started_at: null,
    finished_at: null,
    output: null,
    error: null,
  };
}

describe("Workflow", () => {
  it("renders all six stages", () => {
    render(<Workflow agents={[]} projectStatus="created" />);
    for (const label of ["Product", "Architect", "Developers", "Code Review", "Approval", "Testing"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("shows the approval stage when waiting", () => {
    const agents = [
      agent("pm", "completed"),
      agent("architect", "completed"),
      agent("frontend", "completed"),
      agent("backend", "completed"),
      agent("reviewer", "completed"),
    ];
    render(<Workflow agents={agents} projectStatus="waiting_for_approval" />);
    expect(screen.getByText("Approval")).toBeInTheDocument();
    expect(screen.getByText(/up to the configured repair limit/i)).toBeInTheDocument();
  });
});
