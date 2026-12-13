import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ActivityFeed } from "./ActivityFeed";
import type { LedgerEvent } from "../types";

const events: LedgerEvent[] = [
  {
    id: 1,
    ts: new Date().toISOString(),
    project_id: 4,
    agent: "pm",
    status: "completed",
    message: "PRD ready: 2 stories",
    data: null,
  },
  {
    id: 2,
    ts: new Date().toISOString(),
    project_id: 4,
    agent: "tester",
    status: "failed",
    message: "1 test failed",
    data: null,
  },
];

describe("ActivityFeed", () => {
  it("shows an empty state without events", () => {
    render(<ActivityFeed events={[]} />);
    expect(screen.getByText("No activity yet")).toBeInTheDocument();
  });

  it("renders newest events first with readable agent labels", () => {
    render(<ActivityFeed events={events} />);
    const entries = screen.getAllByRole("listitem");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent("Testing Engineer");
    expect(entries[0]).toHaveTextContent("1 test failed");
    expect(entries[1]).toHaveTextContent("Product Manager");
    expect(screen.getByText("failed")).toBeInTheDocument();
  });

  it("honours the limit", () => {
    render(<ActivityFeed events={events} limit={1} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});
