import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AdminCompletionTracker from "./AdminCompletionTracker";

describe("AdminCompletionTracker", () => {
  it("shows effort-weighted completion and a transparent forecast", () => {
    render(<AdminCompletionTracker />);
    expect(screen.getByRole("heading", { name: "ArcTester completion" })).toBeInTheDocument();
    expect(screen.getByText("29%")).toBeInTheDocument();
    expect(screen.getByText("28 of 98 effort points done")).toBeInTheDocument();
    expect(screen.getByText("70")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Verified ArcTester completion" })).toHaveAttribute("aria-valuenow", "29");
    expect(screen.getByText(/3–5 points per week/)).toBeInTheDocument();
  });

  it("filters work items by status and recalculates the forecast when velocity changes", () => {
    render(<AdminCompletionTracker />);
    fireEvent.change(screen.getByRole("combobox", { name: "Filter work items" }), { target: { value: "Not started" } });
    expect(screen.getByText("Additional declarative primitives, transitions and deterministic cross-scene seeking")).toBeInTheDocument();
    expect(screen.queryByText("Core student practice, question bank, exam, progress and admin workflows")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: /Planning velocity/ }), { target: { value: "10" } });
    expect(screen.getByText(/At 10 points\/week: about 7 weeks/)).toBeInTheDocument();
  });
});
