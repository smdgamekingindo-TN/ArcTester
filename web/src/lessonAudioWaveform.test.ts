import { describe, expect, it } from "vitest";
import { audioClockToTimelineMs, captionCueSeekMs, getActiveCaptionCueIndex, getAudioFileValidationError, buildWaveformPeaks, getCaptionWaveformSegments, formatWaveformTimestamp, getWaveformTimelineDuration, waveformKeyboardSeek, waveformPositionToMs } from "./lessonAudioWaveform";

describe("lesson audio waveform helpers", () => {
  it("uses one timeline long enough for both the scene and narration", () => {
    expect(getWaveformTimelineDuration(12000, 9000)).toBe(12000);
    expect(getWaveformTimelineDuration(8000, 15000)).toBe(15000);
    expect(getWaveformTimelineDuration(-1, Number.NaN)).toBe(0);
  });
  it("accepts audio MIME types and common extensions when MIME is missing", () => {\n    expect(getAudioFileValidationError({ type: "audio/mpeg", name: "voice.bin", size: 10 })).toBeNull();\n    expect(getAudioFileValidationError({ type: "", name: "voice.mp3", size: 10 })).toBeNull();\n    expect(getAudioFileValidationError({ type: "application/octet-stream", name: "voice.m4a", size: 10 })).toBeNull();\n    expect(getAudioFileValidationError({ type: "image/png", name: "photo.png", size: 10 })).not.toBeNull();\n    expect(getAudioFileValidationError({ type: "audio/wav", name: "empty.wav", size: 0 })).toContain("empty");\n  });\n  it("identifies the caption cue under the playhead with half-open boundaries", () => {
    const cues = [{ startMs: 1000, endMs: 2000, text: "A" }, { startMs: 2000, endMs: 3000, text: "B" }];
    expect(getActiveCaptionCueIndex(cues, 999)).toBeNull();
    expect(getActiveCaptionCueIndex(cues, 1000)).toBe(0);
    expect(getActiveCaptionCueIndex(cues, 1999)).toBe(0);
    expect(getActiveCaptionCueIndex(cues, 2000)).toBe(1);
    expect(getActiveCaptionCueIndex(cues, 3000)).toBeNull();
    expect(getActiveCaptionCueIndex(cues, Number.NaN)).toBeNull();
  });
  it("clamps caption cue seeks to the available audio duration", () => {
    expect(captionCueSeekMs(2500, 10000)).toBe(2500);
    expect(captionCueSeekMs(-50, 10000)).toBe(0);
    expect(captionCueSeekMs(12000, 10000)).toBe(10000);
    expect(captionCueSeekMs(2500, 0)).toBe(0);
    expect(captionCueSeekMs(Number.NaN, 10000)).toBe(0);
  });
  it("formats caption timestamps consistently and handles invalid values", () => {
    expect(formatWaveformTimestamp(0)).toBe("0:00.0");
    expect(formatWaveformTimestamp(1250)).toBe("0:01.2");
    expect(formatWaveformTimestamp(61500)).toBe("1:01.5");
    expect(formatWaveformTimestamp(-10)).toBe("0:00.0");
    expect(formatWaveformTimestamp(Number.NaN)).toBe("0:00.0");
  });
  it("builds bounded peak buckets across mono and stereo channels", () => {
    const roundPeaks = (peaks: ReturnType<typeof buildWaveformPeaks>) =>
      peaks.map(({ min, max }) => ({ min: Number(min.toFixed(6)), max: Number(max.toFixed(6)) }));

    expect(roundPeaks(buildWaveformPeaks([new Float32Array([-1, 0.2, 0.8, -0.4])], 2))).toEqual([
      { min: -1, max: 0.2 }, { min: -0.4, max: 0.8 },
    ]);
    expect(roundPeaks(buildWaveformPeaks([new Float32Array([-0.5, 0.1]), new Float32Array([0.7, -0.9])], 1))).toEqual([
      { min: -0.9, max: 0.7 },
    ]);
  });

  it("handles empty, invalid and non-finite samples safely", () => {
    expect(buildWaveformPeaks([], 2)).toEqual([]);
    expect(buildWaveformPeaks([new Float32Array()], 2)).toEqual([{ min: 0, max: 0 }, { min: 0, max: 0 }]);
    expect(buildWaveformPeaks([new Float32Array([Number.NaN, Infinity])], 1)).toEqual([{ min: 0, max: 0 }]);
    expect(buildWaveformPeaks([new Float32Array([1])], 0)).toEqual([]);
  });

  it("maps pointer positions to clamped audio timestamps", () => {
    expect(waveformPositionToMs(150, 100, 100, 10000)).toBe(5000);
    expect(waveformPositionToMs(50, 100, 100, 10000)).toBe(0);
    expect(waveformPositionToMs(250, 100, 100, 10000)).toBe(10000);
    expect(waveformPositionToMs(120, 100, 0, 10000)).toBe(0);
  });

  it("maps caption cue intervals onto the waveform without out-of-range regions", () => {
    expect(getCaptionWaveformSegments([
      { startMs: 1000, endMs: 2500, text: "A" },
      { startMs: -100, endMs: 500, text: "B" },
      { startMs: 9000, endMs: 12000, text: "C" },
      { startMs: 800, endMs: 800, text: "Empty" },
    ], 10000)).toEqual([
      { index: 0, startMs: 1000, endMs: 2500, leftPct: 10, widthPct: 15, text: "A" },
      { index: 1, startMs: 0, endMs: 500, leftPct: 0, widthPct: 5, text: "B" },
      { index: 2, startMs: 9000, endMs: 10000, leftPct: 90, widthPct: 10, text: "C" },
    ]);
  });
});


describe("audio clock to lesson timeline synchronization", () => {
  it("maps media seconds to scene-local milliseconds", () => {
    expect(audioClockToTimelineMs(1.25, 5000)).toBe(1250);
    expect(audioClockToTimelineMs(0, 5000)).toBe(0);
  });
  it("clamps audio outside the authored scene duration", () => {
    expect(audioClockToTimelineMs(-2, 5000)).toBe(0);
    expect(audioClockToTimelineMs(8, 5000)).toBe(5000);
  });
  it("fails safely for invalid clocks and non-positive scene durations", () => {
    expect(audioClockToTimelineMs(Number.NaN, 5000)).toBe(0);
    expect(audioClockToTimelineMs(Infinity, 5000)).toBe(0);
    expect(audioClockToTimelineMs(2, 0)).toBe(0);
  });
});

describe("waveform keyboard seeking", () => {
  it("supports one-second and five-second seeking plus media boundaries", () => {
    expect(waveformKeyboardSeek(10, 30, "ArrowRight")).toBe(11);
    expect(waveformKeyboardSeek(10, 30, "ArrowLeft")).toBe(9);
    expect(waveformKeyboardSeek(10, 30, "PageUp")).toBe(15);
    expect(waveformKeyboardSeek(10, 30, "PageDown")).toBe(5);
    expect(waveformKeyboardSeek(10, 30, "Home")).toBe(0);
    expect(waveformKeyboardSeek(10, 30, "End")).toBe(30);
  });
  it("clamps seeks and ignores unsupported keys or invalid clocks", () => {
    expect(waveformKeyboardSeek(0, 30, "ArrowLeft")).toBe(0);
    expect(waveformKeyboardSeek(29, 30, "PageUp")).toBe(30);
    expect(waveformKeyboardSeek(10, 30, "Enter")).toBeNull();
    expect(waveformKeyboardSeek(Number.NaN, 30, "ArrowRight")).toBeNull();
  });
});
