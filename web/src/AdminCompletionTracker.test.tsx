import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AdminCompletionTracker from "./AdminCompletionTracker";

describe("AdminCompletionTracker", () => {
  it("separates first-release readiness from full-roadmap progress", () => {
    render(<AdminCompletionTracker />);
    expect(screen.getByRole("heading", { name: "ArcTester completion" })).toBeInTheDocument();
    expect(screen.getByText("62%")).toBeInTheDocument();
    expect(screen.getByText("8 of 13 release-gate points verified")).toBeInTheDocument();
    expect(screen.getByText("29%")).toBeInTheDocument();
    expect(screen.getByText("28 of 98 total effort points done")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Verified first-release readiness" })).toHaveAttribute("aria-valuenow", "62");
    expect(screen.getByText(/Post-launch lesson-engine features are excluded/)).toBeInTheDocument();
    expect(screen.queryByText(/points per week/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Estimated finish/)).not.toBeInTheDocument();
  });

  it("filters work by milestone and status", () => {
    render(<AdminCompletionTracker />);
    fireEvent.change(screen.getByRole("combobox", { name: "Filter milestone" }), { target: { value: "Post-launch" } });
    expect(screen.getByText("Additional declarative primitives, transitions and deterministic cross-scene seeking")).toBeInTheDocument();
    expect(screen.queryByText("Core student practice, question bank, exam, progress and admin workflows")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Filter work items" }), { target: { value: "Not started" } });
    expect(screen.getByText("Additional declarative primitives, transitions and deterministic cross-scene seeking")).toBeInTheDocument();
    expect(screen.queryByText("Waveform editing and robust audio-clock/timeline synchronization")).toBeInTheDocument();
  });
});
