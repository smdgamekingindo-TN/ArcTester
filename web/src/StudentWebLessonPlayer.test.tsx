import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentWebLessonPlayer from "./StudentWebLessonPlayer";
import { request } from "./apiClient";

vi.mock("./apiClient", () => ({ request: vi.fn(), API: "/api" }));
const mockedRequest = vi.mocked(request);

const lesson = {
  id: "lesson-1", title: "Arrays made simple", subject: "Data Structures", topic: "Arrays",
  script: {
    title: "Arrays", learningObjectives: ["Understand array indexing", "Trace an array example"],
    sections: [{ heading: "Indexing", explanation: "An array stores values at indexed positions.", example: "A[0] is the first item.", teacherCue: "Remember zero-based indexing." }],
    keyTakeaways: ["Index starts at zero"], groundingNotes: [],
  },
  storyboard: { scenes: [
    { sceneType: "title_card", title: "Welcome", narration: "Today we learn arrays.", onScreenText: "Arrays", durationMs: 5000, captions: [{ startMs: 0, endMs: 1800, text: "Array lesson begins." }, { startMs: 1800, endMs: 4000, text: "Arrays store ordered values." }], visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
    { sceneType: "diagram", title: "Array slots", narration: "Each item has an index.", onScreenText: "", durationMs: 7000, visual: { label: "Slots", items: ["A[0]", "A[1]"], connections: [{ from: "A[0]", to: "A[1]", label: "next" }], equation: "", steps: [] } },
    { sceneType: "checkpoint", title: "Recall", narration: "What index is first?", onScreenText: "", durationMs: 5000, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
  ] },
};

const summary = {
  id: "lesson-1", title: "Arrays made simple", subject: "Data Structures", topic: "Arrays", updatedAt: "2026-11-28T00:00:00.000Z",
  package: { versionId: "version-1", version: 1, schemaVersion: 1, manifestSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
};
const manifest = {
  packageSchemaVersion: 1, lessonId: "lesson-1", versionId: "version-1",
  scenes: lesson.storyboard.scenes.map((scene, index) => ({ sceneId: "scene_" + (index + 1), position: index, durationMs: scene.durationMs })),
};
const packagePayload = {
  manifest,
  scenes: lesson.storyboard.scenes.map((scene, index) => ({ sceneId: "scene_" + (index + 1), position: index, scene })),
};

describe("StudentWebLessonPlayer", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  beforeEach(() => {
    mockedRequest.mockReset();
    mockedRequest.mockResolvedValue({ ok: true, lessons: [summary] } as never);
  });

  it("loads published lessons and navigates through scene content and notes", async () => {
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(packagePayload as never);
    render(<StudentWebLessonPlayer />);
    expect(await screen.findByRole("heading", { name: "Lesson library" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Arrays made simple" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start lesson" }));
    expect(await screen.findByRole("heading", { name: "Welcome" })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Lesson timeline progress" }).getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByText("Array lesson begins.")).toBeTruthy();
    expect(mockedRequest).toHaveBeenCalledWith("/lessons/lesson-1/versions/version-1/package");
    fireEvent.click(screen.getByRole("button", { name: /Next scene/ }));
    expect(await screen.findByRole("heading", { name: "Array slots" })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Lesson timeline progress" }).getAttribute("aria-valuenow")).toBe("29");
    expect(screen.getByText("A[0]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Read lesson notes" }));
    expect(screen.getByRole("heading", { name: "Indexing" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next scene/ }));
    expect(await screen.findByRole("heading", { name: "Recall" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Finish lesson" }));
    expect(await screen.findByRole("heading", { name: "Lesson library" })).toBeTruthy();
  });

  it("lets returning learners pass a resolved checkpoint without submitting another attempt", async () => {
    const payload = {
      ...packagePayload,
      scenes: packagePayload.scenes.map((item, index) => index !== 2 ? item : {
        ...item, scene: { ...item.scene, interaction: {
          type: "single_choice", prompt: "Select the first index", options: ["0", "1"],
        } },
      }),
    };
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(payload as never)
      .mockResolvedValueOnce({ progress: { currentSceneIndex: 2 }, completedCheckpointSceneIds: ["scene_3"],
        guidance: "Review the example." } as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    expect(await screen.findByText(/Checkpoint already completed/)).toBeTruthy();
    expect(screen.getByText("Review the example.")).toBeTruthy();
    expect(screen.queryByRole("button", {name: "Check answer"})).toBeNull();
    expect((screen.getByRole("button", {name: "Finish lesson"}) as HTMLButtonElement).disabled).toBe(false);
  });

  it("requires a correct answer for an interactive checkpoint before finishing", async () => {
    const interactivePayload = {
      ...packagePayload,
      scenes: packagePayload.scenes.map((entry, index) => index === 2 ? {
        ...entry,
        scene: {
          ...entry.scene,
          interaction: {
            type: "single_choice",
            prompt: "Which index is the first array element?",
            options: ["1", "0", "2"],
            correctOptionIndices: [1],
            explanation: "Array indexes start at zero.",
            hint: "Think about zero-based indexing.",
            allowRetry: true,
            maxAttempts: 2,
          },
        },
      } : entry),
    };
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(interactivePayload as never)
      .mockResolvedValueOnce({ progress: null, completedCheckpointSceneIds: [] } as never)
      .mockResolvedValueOnce({ ok: true } as never)
      .mockResolvedValueOnce({ ok: true } as never)
      .mockResolvedValueOnce({ correct: false, canRetry: true, attemptsRemaining: 1, attemptNumber: 1 } as never)
      .mockResolvedValueOnce({ correct: true, canRetry: false, attemptsRemaining: 0, attemptNumber: 2, explanation: "Array indexes start at zero." } as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: /Next scene/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Next scene/ }));
    expect(await screen.findByText("Which index is the first array element?")).toBeTruthy();
    const finish = screen.getByRole("button", { name: "Finish lesson" }) as HTMLButtonElement;
    expect(finish.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "1" }));
    fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
    expect(await screen.findByText("Not quite.")).toBeTruthy();
    expect(mockedRequest).toHaveBeenLastCalledWith(
      "/lessons/lesson-1/versions/version-1/checkpoints/scene_3/attempts",
      expect.objectContaining({ method: "POST", body: expect.stringContaining('"selectedOptionIndices":[0]') }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    fireEvent.click(screen.getByRole("button", { name: "0" }));
    fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
    expect(await screen.findByText("Correct!")).toBeTruthy();
    expect(mockedRequest).toHaveBeenLastCalledWith(
      "/lessons/lesson-1/versions/version-1/checkpoints/scene_3/attempts",
      expect.objectContaining({ method: "POST", body: expect.stringContaining('"selectedOptionIndices":[1]') }),
    );
    expect(finish.disabled).toBe(false);
  });

  it("collects and grades structured trace state in variable order", async () => {
    const tracePayload = {
      ...packagePayload,
      scenes: packagePayload.scenes.map((entry, index) => index === 2 ? {
        ...entry,
        scene: {
          ...entry.scene,
          interaction: {
            type: "trace",
            prompt: "Enter the final stack state.",
            options: ["A", "B"],
            correctOptionIndices: [1],
            traceControl: { variables: ["top", "size"], initialState: ["A", "1"], expectedState: ["B", "2"] },
            explanation: "The final stack has B at the top and size 2.",
            maxAttempts: 2,
          },
        },
      } : entry),
    };
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(tracePayload as never)
      .mockResolvedValueOnce({ progress: null, completedCheckpointSceneIds: [] } as never)
      .mockResolvedValueOnce({ ok: true } as never)
      .mockResolvedValueOnce({ ok: true } as never)
      .mockResolvedValueOnce({ correct: true, canRetry: false, attemptsRemaining: 0, attemptNumber: 1, explanation: "The final stack has B at the top and size 2." } as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: /Next scene/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Next scene/ }));
    expect(await screen.findByLabelText("Final value for top")).toBeTruthy();
    expect((screen.getByLabelText("Final value for top") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Final value for size") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("status").textContent).toContain("0 / 2 filled");
    expect(screen.getByText("A")).toBeTruthy();
    expect(screen.getByText("1")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Final value for top"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("Final value for size"), { target: { value: "2" } });
    expect(screen.getByRole("status").textContent).toContain("2 / 2 filled");
    fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
    expect(await screen.findByText("Correct!")).toBeTruthy();
    expect(mockedRequest).toHaveBeenLastCalledWith(
      "/lessons/lesson-1/versions/version-1/checkpoints/scene_3/attempts",
      expect.objectContaining({ method: "POST", body: expect.stringContaining('"submittedState":["B","2"]') }),
    );
    expect((screen.getByRole("button", { name: "Finish lesson" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("keeps legacy published lessons playable when no immutable package is attached", async () => {
    const legacySummary = { ...summary, package: null };
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [legacySummary] } as never)
      .mockResolvedValueOnce({ ok: true, lesson } as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    expect(await screen.findByRole("heading", { name: "Welcome" })).toBeTruthy();
    expect(mockedRequest).toHaveBeenCalledWith("/lessons/lesson-1");
  });

  it("plays narration from the immutable package object when the manifest contains audio", async () => {
    const narratedPayload = {
      ...packagePayload,
      manifest: {
        ...manifest,
        assets: [{
          assetId: "audio_scene_1",
          sceneId: "scene_1",
          role: "AUDIO",
          objectKey: "lessons/lesson-1/versions/version-1/assets/audio_scene_1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.wav",
          mimeType: "audio/wav",
          sizeBytes: 128,
          sha256: "a".repeat(64),
        }],
      },
    };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["audio"]) });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:packaged-audio"), revokeObjectURL: vi.fn() });
    vi.stubGlobal("Audio", class {
      currentTime = 0;
      ontimeupdate: (() => void) | null = null;
      onended: (() => void) | null = null;
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
      constructor(public src: string) {}
    });
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(narratedPayload as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: "▶ Play narration" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/lessons/lesson-1/versions/version-1/objects/audio_scene_1",
      { credentials: "include" },
    ));
  });

  it("keeps the active narration object URL alive until that audio instance is stopped", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["audio"]) });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:active-audio"), revokeObjectURL });
    vi.stubGlobal("Audio", class {
      currentTime = 0;
      ontimeupdate: (() => void) | null = null;
      onended: (() => void) | null = null;
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
      constructor(public src: string) {}
    });
    const narratedPayload = {
      ...packagePayload,
      manifest: {
        ...manifest,
        assets: [{
          assetId: "audio_scene_1", sceneId: "scene_1", role: "AUDIO",
          objectKey: "lessons/lesson-1/audio.wav", mimeType: "audio/wav",
          sizeBytes: 128, sha256: "a".repeat(64),
        }],
      },
    };
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(narratedPayload as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: "▶ Play narration" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await vi.waitFor(() => expect(revokeObjectURL).not.toHaveBeenCalled());
    fireEvent.click(await screen.findByRole("button", { name: "Stop audio" }));
    await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:active-audio"));
  });

  it("stops a pending narration request when the learner changes scenes", async () => {
    let resolveAudio!: (value: { ok: boolean; blob: () => Promise<Blob> }) => void;
    const fetchMock = vi.fn(() => new Promise<{ ok: boolean; blob: () => Promise<Blob> }>((resolve) => { resolveAudio = resolve; }));
    const createObjectURL = vi.fn(() => "blob:stale-audio");
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL: vi.fn() });
    vi.stubGlobal("Audio", class {
      currentTime = 0;
      ontimeupdate: (() => void) | null = null;
      onended: (() => void) | null = null;
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
      constructor(public src: string) {}
    });
    const narratedPayload = {
      ...packagePayload,
      manifest: {
        ...manifest,
        assets: [{
          assetId: "audio_scene_1", sceneId: "scene_1", role: "AUDIO",
          objectKey: "lessons/lesson-1/audio.wav", mimeType: "audio/wav",
          sizeBytes: 128, sha256: "a".repeat(64),
        }],
      },
    };
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(narratedPayload as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: "▶ Play narration" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Next scene/ }));
    resolveAudio({ ok: true, blob: async () => new Blob(["stale"]) });
    await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Array slots" })).toBeTruthy());
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("cleans up narration audio when the browser rejects playback", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["audio"]) });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:rejected-audio"), revokeObjectURL });
    vi.stubGlobal("Audio", class {
      currentTime = 0;
      ontimeupdate: (() => void) | null = null;
      onended: (() => void) | null = null;
      play = vi.fn().mockRejectedValue(new Error("Playback was blocked."));
      pause = vi.fn();
      constructor(public src: string) {}
    });
    const narratedPayload = {
      ...packagePayload,
      manifest: {
        ...manifest,
        assets: [{
          assetId: "audio_scene_1", sceneId: "scene_1", role: "AUDIO",
          objectKey: "lessons/lesson-1/audio.wav", mimeType: "audio/wav",
          sizeBytes: 128, sha256: "a".repeat(64),
        }],
      },
    };
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(narratedPayload as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: "▶ Play narration" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Playback was blocked.");
    await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:rejected-audio"));
    expect(screen.queryByRole("button", { name: "Stop audio" })).toBeNull();
  });

  it("falls back to legacy narration delivery when a published package has no audio asset", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["audio"]) });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:legacy-audio"), revokeObjectURL: vi.fn() });
    vi.stubGlobal("Audio", class {
      currentTime = 0;
      ontimeupdate: (() => void) | null = null;
      onended: (() => void) | null = null;
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
      constructor(public src: string) {}
    });
    mockedRequest.mockReset();
    mockedRequest
      .mockResolvedValueOnce({ ok: true, lessons: [summary] } as never)
      .mockResolvedValueOnce({ ok: true, script: lesson.script } as never)
      .mockResolvedValueOnce(packagePayload as never);
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: "▶ Play narration" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/lessons/lesson-1/scenes/0/audio",
      { credentials: "include" },
    ));
  });

  it("shows an empty state when no published lessons exist", async () => {
    mockedRequest.mockResolvedValue({ ok: true, lessons: [] } as never);
    render(<StudentWebLessonPlayer />);
    expect(await screen.findByText(/No published lessons are available yet/)).toBeTruthy();
  });

  it("allows continuing after an incorrect answer when retries are disabled", async () => {
    const noRetryPayload = {
      ...packagePayload,
      scenes: packagePayload.scenes.map((entry, index) => index === 2 ? {
        ...entry,
        scene: {
          ...entry.scene,
          interaction: {
            type: "single_choice", prompt: "Which index is first?", options: ["1", "0"],
            correctOptionIndices: [1], explanation: "The first index is zero.",
            allowRetry: false, maxAttempts: 1,
          },
        },
      } : entry),
    };
    mockedRequest.mockReset();
    mockedRequest.mockImplementation(async (path, options) => {
      if (path === "/lessons") return { ok: true, lessons: [summary] } as never;
      if (path === "/lessons/lesson-1/script") return { ok: true, script: lesson.script } as never;
      if (path === "/lessons/lesson-1/versions/version-1/package") return noRetryPayload as never;
      if (path === "/lessons/lesson-1/progress" && !options?.method) {
        return { progress: null, completedCheckpointSceneIds: [] } as never;
      }
      if (path === "/lessons/lesson-1/progress" && options?.method === "POST") return { ok: true } as never;
      if (path === "/lessons/lesson-1/versions/version-1/checkpoints/scene_3/attempts") {
        return { correct: false, canRetry: false, attemptsRemaining: 0, attemptNumber: 1 } as never;
      }
      throw new Error(`Unexpected lesson request: ${path}`);
    });
    render(<StudentWebLessonPlayer />);
    fireEvent.click(await screen.findByRole("button", { name: "Start lesson" }));
    fireEvent.click(await screen.findByRole("button", { name: /Next scene/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Next scene/ }));
    fireEvent.click(screen.getByRole("button", { name: "1" }));
    fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
    expect(await screen.findByText("Not quite.")).toBeTruthy();
    const finish = screen.getByRole("button", { name: "Finish lesson" }) as HTMLButtonElement;
    expect(finish.disabled).toBe(false);
    fireEvent.click(finish);
    expect(await screen.findByRole("heading", { name: "Lesson library" })).toBeTruthy();
  });
});
