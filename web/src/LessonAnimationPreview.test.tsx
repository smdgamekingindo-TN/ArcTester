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
    expect(screen.getByText("Push B")).toHaveClass("is-visible");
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

  it("edits a keyframe duration and easing without changing its timing or other cues", () => {
    const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
    const first: TimelineAction = { atMs: 500, action: "move_item", targetIndex: 0, x: 12, durationMs: 600, easing: "linear" };
    const other: TimelineAction = { atMs: 900, action: "scale_item", targetIndex: 0, scale: 2 };
    render(<LessonAnimationPreview scene={{ durationMs: 2000, visual: { items: ["Box"] }, timeline: [first, other] }} sceneNumber={1} onTimelineChange={onTimelineChange}/>);

    fireEvent.change(screen.getByLabelText("Duration for keyframe 1"), { target: { value: "1250" } });
    expect(onTimelineChange).toHaveBeenLastCalledWith([{ ...first, durationMs: 1250 }, other]);

    fireEvent.change(screen.getByLabelText("Easing for keyframe 1"), { target: { value: "ease_out" } });
    expect(onTimelineChange).toHaveBeenLastCalledWith([{ ...first, easing: "ease_out" }, other]);
  });

  it("clamps keyframe duration to the supported schema range", () => {
    const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
    render(<LessonAnimationPreview scene={{ durationMs: 2000, visual: { items: ["Box"] }, timeline: [
      { atMs: 500, action: "move_item", targetIndex: 0, x: 12, durationMs: 600 },
    ] }} sceneNumber={1} onTimelineChange={onTimelineChange}/>);
    fireEvent.change(screen.getByLabelText("Duration for keyframe 1"), { target: { value: "20000" } });
    expect(onTimelineChange).toHaveBeenCalledWith([
      expect.objectContaining({ durationMs: 10000 }),
    ]);
  });


  it("duplicates a selected keyframe at the next snapped time without changing the source cue", () => {
    const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
    const first: TimelineAction = { atMs: 500, action: "move_item", targetIndex: 0, x: 12 };
    const second: TimelineAction = { atMs: 900, action: "scale_item", targetIndex: 0, scale: 2 };
    render(<LessonAnimationPreview scene={{ durationMs: 2000, visual: { items: ["Box"] }, timeline: [first, second] }} sceneNumber={1} onTimelineChange={onTimelineChange}/>);
    fireEvent.click(screen.getByRole("button", { name: "Duplicate keyframe 1 for object 1" }));
    expect(onTimelineChange).toHaveBeenCalledWith([first, { ...first, atMs: 550 }, second]);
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


it("renders a morph cue as an interpolated diagram shape", () => {
  const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
  render(<LessonAnimationPreview scene={{
    durationMs: 2000, visual: { items: ["Node"] },
    timeline: [{ atMs: 0, action: "morph_item", targetIndex: 0, shape: "pill", durationMs: 1000 }],
  }} sceneNumber={3} onTimelineChange={onTimelineChange} />);
  const node = screen.getByRole("button", { name: "Select object 1: Node" });
  expect(node).toHaveStyle({ borderRadius: "12px" });
  fireEvent.change(screen.getByLabelText("Scene 3 preview timeline"), { target: { value: "500" } });
  expect(node).toHaveStyle({ borderRadius: "505.5px" });
});


it("adds a path-draw cue for the selected connection at the current playhead", () => {
  const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
  render(<LessonAnimationPreview scene={{
    durationMs: 3000,
    visual: { items: ["A", "B"], connections: [{ from: "A", to: "B" }, { from: "B", to: "C" }] },
    timeline: [],
  }} sceneNumber={4} onTimelineChange={onTimelineChange} />);
  fireEvent.change(screen.getByLabelText("Scene 4 preview timeline"), { target: { value: "800" } });
  fireEvent.change(screen.getByLabelText("Scene 4 selected connection"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Add path-draw cue at playhead" }));
  expect(onTimelineChange).toHaveBeenCalledWith([
    expect.objectContaining({ action: "draw_connection", targetIndex: 1, atMs: 800, durationMs: 1000, easing: "ease_in_out" }),
  ]);
});


it("authors a deterministic scene entrance transition at the preview playhead", () => {
  const onTimelineChange = vi.fn<(timeline: TimelineAction[]) => void>();
  render(<LessonAnimationPreview scene={{ durationMs: 3000, visual: { items: ["A"] }, timeline: [] }} sceneNumber={5} onTimelineChange={onTimelineChange} />);
  fireEvent.change(screen.getByLabelText("Scene 5 preview timeline"), { target: { value: "400" } });
  fireEvent.change(screen.getByLabelText("Scene 5 entrance transition"), { target: { value: "zoom_in" } });
  fireEvent.click(screen.getByRole("button", { name: "Add entrance transition at playhead" }));
  expect(onTimelineChange).toHaveBeenCalledWith([
    expect.objectContaining({ action: "scene_transition", transition: "zoom_in", atMs: 400, durationMs: 700, easing: "ease_in_out" }),
  ]);
});
