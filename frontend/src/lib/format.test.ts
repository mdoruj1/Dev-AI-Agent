import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDuration,
  formatPercent,
  groupFiles,
  isActive,
  statusLabel,
  statusTone,
} from "./format";

describe("format helpers", () => {
  it("labels and tones known statuses", () => {
    expect(statusLabel("waiting_for_approval")).toBe("Awaiting approval");
    expect(statusLabel("needs_human")).toBe("Needs human");
    expect(statusLabel("some_new_state")).toBe("some new state");
    expect(statusTone("completed")).toBe("green");
    expect(statusTone("failed")).toBe("red");
    expect(statusTone("unknown")).toBe("slate");
  });

  it("knows which statuses are active", () => {
    expect(isActive("running")).toBe(true);
    expect(isActive("waiting_for_approval")).toBe(true);
    expect(isActive("completed")).toBe(false);
  });

  it("formats durations", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(450)).toBe("450ms");
    expect(formatDuration(1500)).toBe("1.5s");
    expect(formatDuration(125_000)).toBe("2m 5s");
  });

  it("formats bytes and percentages", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(91.234)).toBe("91.2%");
  });

  it("groups files by their top-level folder", () => {
    expect(
      groupFiles([{ path: "app/main.py" }, { path: "app/models.py" }, { path: "README.md" }]),
    ).toEqual({
      app: ["app/main.py", "app/models.py"],
      root: ["README.md"],
    });
  });
});
