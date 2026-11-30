import { describe, expect, it } from "vitest";
import type { TimelineAction } from "./lessonAnimation";
import { duplicateTimelineCue, moveTimelineCue, removeTimelineCue, sortTimelineCues, updateTimelineCue } from "./lessonTimelineEditor";

const first: TimelineAction = { atMs: 500, action: "move_item", targetIndex: 0, x: 40, durationMs: 600 };
const second: TimelineAction = { atMs: 900, action: "scale_item", targetIndex: 0, scale: 2 };

describe("lesson timeline editing operations", () => {
  it("sorts cues stably when multiple actions share a timestamp", () => {
    expect(sortTimelineCues([second, first])).toEqual([first, second]);
    expect(sortTimelineCues([first, { ...second, atMs: 500 }])).toEqual([first, { ...second, atMs: 500 }]);
  });

  it("moves and snaps one cue while preserving the others", () => {
    expect(moveTimelineCue([first, second], 0, 777, 2000)).toEqual([
      { ...first, atMs: 800 }, second,
    ]);
  });

  it("clamps moved cues to the final millisecond of the scene", () => {
    expect(moveTimelineCue([first, second], 0, 9000, 2000)[1].atMs).toBe(1999);
  });

  it("duplicates a cue without sharing its object and keeps it inside the scene", () => {
    const result = duplicateTimelineCue([first, second], 0, 2000);
    expect(result).toEqual([first, { ...first, atMs: 550 }, second]);
    expect(result[0]).not.toBe(result[1]);
    expect(duplicateTimelineCue([{ ...first, atMs: 1950 }], 0, 2000)[0].atMs).toBe(1900);
  });

  it("updates duration within supported limits without changing cue timing", () => {
    expect(updateTimelineCue([first, second], 0, { durationMs: 20000, easing: "ease_out" })).toEqual([
      { ...first, durationMs: 10000, easing: "ease_out" }, second,
    ]);
    expect(updateTimelineCue([first], 0, { durationMs: 10 })[0].durationMs).toBe(100);
  });

  it("removes only the requested cue and safely ignores invalid indices", () => {
    expect(removeTimelineCue([first, second], 0)).toEqual([second]);
    expect(removeTimelineCue([first], 9)).toEqual([first]);
    expect(moveTimelineCue([first], 9, 100, 1000)).toEqual([first]);
    expect(duplicateTimelineCue([first], 9, 1000)).toEqual([first]);
  });
});
