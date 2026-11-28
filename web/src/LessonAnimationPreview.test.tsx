import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import LessonAnimationPreview from "./LessonAnimationPreview";

describe("LessonAnimationPreview", () => {
  it("renders timeline state, selects objects, and adds a property keyframe at the playhead", () => {
    render(<LessonAnimationPreview scene={{
      durationMs: 3000,
      onScreenText: "Stack push",
      visual: { items: ["A", "B"], steps: ["Create stack", "Push A", "Push B"] },
      timeline: [
        { atMs: 1000, action: "reveal_item", targetIndex: 1 },
        { atMs: 1500, action: "reveal_step", targetIndex: 2 },
        { atMs: 1000, action: "highlight_item", targetIndex: 1, durationMs: 1000 },
      ],
    }} sceneNumber={2}/>);
    expect(screen.getByRole("region", { name: "Scene 2 animation preview" })).toBeInTheDocument();
    expect(screen.getByText("Stack push")).toBeInTheDocument();
    const scrubber = screen.getByLabelText("Scene 2 preview timeline");
    fireEvent.change(scrubber, { target: { value: "1800" } });
    expect(scrubber).toHaveValue("1800");
    expect(screen.getByText("1.8s / 3.0s")).toBeInTheDocument();
    expect(screen.getByText("B").parentElement).toHaveStyle({ opacity: "1" });
    expect(screen.getByText("Push B").parentElement).toHaveClass("is-visible");\n    fireEvent.change(screen.getByLabelText("Scene 2 track property"), { target: { value: "scale_item" } });\n    fireEvent.change(screen.getByLabelText("Scene 2 keyframe value"), { target: { value: "1.5" } });\n    fireEvent.click(screen.getByRole("button", { name: "Add keyframe at playhead" }));\n    expect(screen.getByText(/scale · 1.8s/)).toBeInTheDocument();
  });
});
