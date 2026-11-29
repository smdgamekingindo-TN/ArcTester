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

  it("filters roadmap tasks while keeping release-gate tasks pinned", () => {
    render(<AdminCompletionTracker />);
    fireEvent.change(screen.getByRole("combobox", { name: "Filter milestone" }), { target: { value: "Post-launch" } });

    expect(screen.getByText("Additional declarative primitives, transitions and deterministic cross-scene seeking")).toBeInTheDocument();
    // The release gate is intentionally rendered in a separate, always-visible section.
    expect(screen.getByText("Core student practice, question bank, exam, progress and admin workflows")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "Filter work items" }), { target: { value: "Not started" } });
    expect(screen.getByText("Additional declarative primitives, transitions and deterministic cross-scene seeking")).toBeInTheDocument();
    expect(screen.getByText("Waveform editing and robust audio-clock/timeline synchronization")).toBeInTheDocument();
    expect(screen.getByText("Complete and review one Stack or Queue vertical-slice lesson")).toBeInTheDocument();
    // P-01 remains visible because it belongs to the pinned release-gate section.
    expect(screen.getByText("Core student practice, question bank, exam, progress and admin workflows")).toBeInTheDocument();
  });
});
