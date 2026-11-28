import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import LessonAnimationPreview from "./LessonAnimationPreview";
import type { TimelineAction } from "./lessonAnimation";

describe("LessonAnimationPreview", () => {
  it("renders timeline state, selects objects, and adds an X or Y property keyframe at the playhead", () => {
    const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
    render(<LessonAnimationPreview scene={{
      durationMs: 3000,
      onScreenText: "Stack push",
      visual: { items: ["A", "B"], steps: ["Create stack", "Push A", "Push B"] },
      timeline: [
        { atMs: 1000, action: "reveal_item", targetIndex: 1 },
        { atMs: 1500, action: "reveal_step", targetIndex: 2 },
        { atMs: 1000, action: "highlight_item", targetIndex: 1, durationMs: 1000 },
      ],
    }} sceneNumber={2} onTimelineChange={onTimelineChange}/>);
    expect(screen.getByRole("region", { name: "Scene 2 animation preview" })).toBeInTheDocument();
    expect(screen.getByText("Stack push")).toBeInTheDocument();
    const scrubber = screen.getByLabelText("Scene 2 preview timeline");
    fireEvent.change(scrubber, { target: { value: "1800" } });
    expect(scrubber).toHaveValue("1800");
    expect(screen.getByText("1.8s / 3.0s")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select object 2: B" })).toHaveStyle({ opacity: "1" });
    expect(screen.getByText("Push B").parentElement).toHaveClass("is-visible");
    expect(screen.getByText(/current position x at 1.8s/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Scene 2 track property"), { target: { value: "scale_item" } });
    fireEvent.change(screen.getByLabelText("Scene 2 keyframe value"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Add keyframe at playhead" }));
    expect(onTimelineChange).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ action: "scale_item", targetIndex: 0, atMs: 1800, scale: 1.5 }),
    ]));

    fireEvent.change(screen.getByLabelText("Scene 2 track property"), { target: { value: "move_item" } });
    fireEvent.change(screen.getByLabelText("Scene 2 position axis"), { target: { value: "y" } });
    fireEvent.change(screen.getByLabelText("Scene 2 keyframe value"), { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: "Add keyframe at playhead" }));
    expect(onTimelineChange).toHaveBeenLastCalledWith(expect.arrayContaining([
      expect.objectContaining({ action: "move_item", targetIndex: 0, atMs: 1800, y: 42 }),
    ]));
  });

  it("moves a keyframe along the scene timeline and preserves other cue timing", () => {
    const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
    const first: TimelineAction = { atMs: 500, action: "move_item", targetIndex: 0, x: 12 };
    const other: TimelineAction = { atMs: 700, action: "reveal_step", targetIndex: 1 };
    const later: TimelineAction = { atMs: 1200, action: "scale_item", targetIndex: 0, scale: 2 };
    render(<LessonAnimationPreview scene={{ durationMs: 2000, visual: { items: ["Box"] }, timeline: [first, other, later] }} sceneNumber={1} onTimelineChange={onTimelineChange}/>);
    fireEvent.change(screen.getByRole("slider", { name: "Move keyframe 1 for object 1" }), { target: { value: "1000" } });
    expect(onTimelineChange).toHaveBeenCalledWith([
      other,
      { ...first, atMs: 1000 },
      later,
    ]);
  });

  it("removes only the selected cue from the timeline", () => {
    const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
    const first: TimelineAction = { atMs: 500, action: "move_item", targetIndex: 0, x: 12 };
    const second: TimelineAction = { atMs: 900, action: "scale_item", targetIndex: 0, scale: 2 };
    render(<LessonAnimationPreview scene={{ durationMs: 2000, visual: { items: ["Box"] }, timeline: [first, second] }} sceneNumber={1} onTimelineChange={onTimelineChange}/>);
    fireEvent.click(screen.getByRole("button", { name: "Remove keyframe 1 for object 1" }));
    expect(onTimelineChange).toHaveBeenCalledWith([second]);
  });
});
