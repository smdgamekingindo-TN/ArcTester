import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminLessonStudio from "./AdminLessonStudio";

const script = {
  title: "Stack basics",
  learningObjectives: ["Explain LIFO", "Trace push and pop"],
  sections: [
    { heading: "Meaning", explanation: "A stack stores values using last in first out order.", example: "A stack of plates.", teacherCue: "" },
    { heading: "Operations", explanation: "Push adds an item and pop removes the most recent item.", example: "Push A then B; pop returns B.", teacherCue: "" },
  ],
  keyTakeaways: ["Stack follows LIFO", "Push and pop work at the top"],
  groundingNotes: [],
};
const storyboard = { scenes: [
  { sceneType: "title_card", title: "Stack", narration: "Introduce the stack data structure.", onScreenText: "Stack", durationMs: 3000, visual: {} },
  { sceneType: "step_sequence", title: "Push", narration: "Show how values are added to the top.", onScreenText: "Push", durationMs: 5000, visual: { steps: ["Push A", "Push B"] } },
  { sceneType: "checkpoint", title: "Recall", narration: "Recall which item is removed first.", onScreenText: "Which pops first?", durationMs: 4000, visual: {}, interaction: { type: "single_choice", prompt: "Which item is removed first?", options: ["A", "B"], correctOptionIndices: [1], explanation: "A stack uses last in, first out order." } },
] };
const draft = {
  id: "draft-1", title: script.title, subject: "Computer Science", topic: "Stacks",
  status: "DRAFT", provider: "nvidia", model: "test-model",
  createdAt: "2026-11-22T00:00:00.000Z", updatedAt: "2026-11-22T00:00:00.000Z",
  sourceTitle: "Stack notes", sourceText: "Stack source material ".repeat(8),
  scriptJson: JSON.stringify(script), storyboardJson: JSON.stringify(storyboard),
};
function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("AdminLessonStudio", () => {
  it("imports a prepared lesson package as a draft without generating AI content", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) {
        return response({ drafts: [draft] });
      }
      if (url.pathname === "/admin/lesson-drafts/import" && init?.method === "POST") {
        return response({ ok: true, draft }, 201);
      }
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) {
        return response({ draft });
      }
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);
    const packageText = JSON.stringify({
      title: script.title, subject: "Computer Science", topic: "Stacks", script, storyboard,
    });
    const packageFile = new File([packageText], "stacks.lesson.json", { type: "application/json" });
    Object.defineProperty(packageFile, "text", { value: async () => packageText });

    fireEvent.change(screen.getByLabelText("Import finished lesson package"), { target: { files: [packageFile] } });

    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/lesson-drafts/import"),
      expect.objectContaining({ method: "POST", credentials: "include" }),
    ));
    const importCall = fetchMock.mock.calls.find((call) => String(call[0]).includes("/admin/lesson-drafts/import"));
    const imported = JSON.parse(String((importCall?.[1] as RequestInit | undefined)?.body));
    expect(imported).toMatchObject({ fileName: "stacks.lesson.json", title: script.title, subject: "Computer Science", topic: "Stacks" });
    expect(screen.getByText(/Imported stacks.lesson.json as an unpublished draft/)).toBeInTheDocument();
  });

  it("saves the current narration before uploading scene audio to private storage", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) return response({ draft });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && init?.method === "PATCH") return response({ ok: true, draft });
      if (url.pathname === "/admin/lesson-drafts/draft-1/scenes/1/audio" && init?.method === "POST") return response({ ok: true, audio: { sceneIndex: 1, mimeType: "audio/mpeg" } }, 201);
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Scene 2 narration"), { target: { value: "Updated narration for the push operation." } });
    const audioFile = new File([new Uint8Array(128)], "push-narration.mp3", { type: "audio/mpeg" });
    fireEvent.change(screen.getByLabelText("Upload narration for Scene 2"), { target: { files: [audioFile] } });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/lesson-drafts/draft-1/scenes/1/audio"),
      expect.objectContaining({ method: "POST", credentials: "include" }),
    ));
    const calls = fetchMock.mock.calls;
    const patchIndex = calls.findIndex(call => (call[1] as RequestInit | undefined)?.method === "PATCH");
    const uploadIndex = calls.findIndex(call => String(call[0]).includes("/scenes/1/audio"));
    expect(patchIndex).toBeGreaterThanOrEqual(0);
    expect(uploadIndex).toBeGreaterThan(patchIndex);
    const saved = JSON.parse(String((calls[patchIndex][1] as RequestInit).body));
    expect(saved.storyboard.scenes[1].narration).toBe("Updated narration for the push operation.");
    const uploaded = JSON.parse(String((calls[uploadIndex][1] as RequestInit).body));
    expect(uploaded).toMatchObject({ mimeType: "audio/mpeg", voice: "unknown", model: "unknown" });
    expect(uploaded.base64).toBeTruthy();
    expect(await screen.findByText(/Narration uploaded for Scene 2/)).toBeInTheDocument();
  });

  it("opens an existing draft, reviews and publishes it without remote generation", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) {
        return response({ drafts: [draft] });
      }
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) {
        return response({ draft });
      }
      if (url.pathname === "/admin/lesson-drafts/draft-1" && init?.method === "PATCH") {
        return response({ ok: true, draft });
      }
      if (url.pathname === "/admin/lesson-drafts/draft-1/package/publish" && init?.method === "POST") {
        return response({ ok: true, version: { version: 1, versionId: "version-1", sceneCount: 3, uploadedObjectCount: 4, reusedObjectCount: 0 } }, 201);
      }
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);

    expect(await screen.findByRole("heading", { name: "Lesson Studio" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate lesson draft" })).not.toBeInTheDocument();
    expect(await screen.findByText("Stack basics")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search saved lessons"), {target:{value:"unrelated"}});
    expect(screen.queryByText("Stack basics")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name:"Clear search" }));
    fireEvent.click(screen.getByRole("button", { name: "Open draft" }));
    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "3 scenes" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scene 3 on-screen text")).toHaveValue("Which pops first?");
    expect(screen.getByLabelText("Scene 2 animation action")).toHaveValue("reveal_step");
    fireEvent.change(screen.getByLabelText("Scene 2 cue start"), { target: { value: "700" } });
    fireEvent.change(screen.getByLabelText("Scene 2 cue target"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Scene 2 animation cue" }));
    expect(screen.getByText("Cue 1 · reveal_step")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Scene 2 cue 1 start"), { target: { value: "900" } });
    fireEvent.change(screen.getByLabelText("Scene 2 cue 1 duration"), { target: { value: "800" } });
    fireEvent.change(screen.getByLabelText("Scene 2 cue 1 easing"), { target: { value: "ease_out" } });

    fireEvent.change(screen.getByLabelText("Lesson title"), { target: { value: "Stack operations" } });
    fireEvent.change(screen.getByLabelText("Lesson audience scope"), { target: { value: "BRANCH" } });
    fireEvent.change(screen.getByLabelText("Diploma branch"), { target: { value: "Diploma in Computer Engineering" } });
    fireEvent.change(screen.getByLabelText("Scene 2 title"), { target: { value: "Push operation visual" } });
    expect(screen.getByRole("button", { name: "Publish lesson" })).toBeDisabled();
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/lesson-drafts/draft-1"),
      expect.objectContaining({ method: "PATCH", credentials: "include" }),
    ));
    const patchCall = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === "PATCH");
    const saved = JSON.parse(String((patchCall?.[1] as RequestInit | undefined)?.body));
    expect(saved).toMatchObject({ title: "Stack operations", audienceScope: "BRANCH", targetBranchName: "Diploma in Computer Engineering" });
    expect(saved.script.title).toBe(saved.title);
    expect(saved.storyboard.scenes[1].title).toBe("Push operation visual");
    expect(saved.storyboard.scenes[1].timeline).toEqual([expect.objectContaining({ atMs: 900, durationMs: 800, action: "reveal_step", targetIndex: 1, easing: "ease_out" })]);

    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Publish lesson" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/lesson-drafts/draft-1/package/publish"),
      expect.objectContaining({ method: "POST", credentials: "include" }),
    ));
    expect(await screen.findByText("Published · Student visible")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("/admin/lesson-drafts/generate"))).toBe(false);
  });

  it("authors diagram camera pan and zoom cues without an item target", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) return response({ draft });
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Scene 2 type"), { target: { value: "diagram" } });
    fireEvent.change(screen.getByLabelText("Scene 2 animation action"), { target: { value: "camera_transform" } });
    expect(screen.queryByLabelText("Scene 2 cue target")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Scene 2 cue value"), { target: { value: "120" } });
    fireEvent.change(screen.getByLabelText("Scene 2 cue secondary value"), { target: { value: "-40" } });
    fireEvent.change(screen.getByLabelText("Scene 2 camera zoom"), { target: { value: "1.6" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Scene 2 animation cue" }));

    expect(screen.getByText("Cue 1 · camera_transform")).toBeInTheDocument();
    expect(screen.getByText("Camera X")).toBeInTheDocument();
    expect(screen.getByText("Camera Y")).toBeInTheDocument();
    expect(screen.getByText("Camera zoom")).toBeInTheDocument();
    expect(screen.queryByText(/camera motion outside a diagram scene/i)).not.toBeInTheDocument();
  });

  it("copies an animation cue between scenes and clamps its target to the destination", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) return response({ draft });
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Scene 2 cue start"), { target: { value: "700" } });
    fireEvent.change(screen.getByLabelText("Scene 2 cue target"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Scene 2 animation cue" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy Scene 2 cue 1" }));
    fireEvent.change(screen.getByLabelText("Scene 1 steps"), { target: { value: "Initialize" } });
    fireEvent.click(screen.getByRole("button", { name: "Paste cue into Scene 1" }));

    expect(screen.getAllByText("Cue 1 · reveal_step")).toHaveLength(2);
    expect(screen.getByLabelText("Scene 1 cue 1 target")).toHaveValue(0);
    expect(screen.getByLabelText("Scene 1 cue 1 start")).toHaveValue(700);
  });


  it("supports undo and redo across visual storyboard edits", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) return response({ draft });
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();

    const titleInput = screen.getByLabelText("Scene 2 title");
    expect(titleInput).toHaveValue("Push");
    fireEvent.change(titleInput, { target: { value: "Push operation animation" } });
    expect(titleInput).toHaveValue("Push operation animation");

    const undo = screen.getByRole("button", { name: "Undo storyboard change" });
    const redo = screen.getByRole("button", { name: "Redo storyboard change" });
    expect(undo).toBeEnabled();
    fireEvent.click(undo);
    expect(titleInput).toHaveValue("Push");
    expect(redo).toBeEnabled();

    fireEvent.click(redo);
    expect(titleInput).toHaveValue("Push operation animation");
    expect(redo).toBeDisabled();
  });

  it("authors a checkpoint interaction through the visual editor and saves it in the storyboard", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) return response({ draft });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && init?.method === "PATCH") return response({ ok: true, draft });
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();

    // The shared draft fixture already contains an interaction. Remove it first so
    // this test exercises the editor's empty-to-configured authoring path.
    fireEvent.click(screen.getByRole("button", { name: "Remove checkpoint interaction" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add checkpoint interaction" }));
    fireEvent.change(screen.getByLabelText("Scene 3 interaction prompt"), { target: { value: "Which item is popped first?" } });
    fireEvent.change(screen.getByLabelText("Scene 3 interaction options"), { target: { value: "A\nB\nC" } });
    fireEvent.change(screen.getByLabelText("Scene 3 correct option indexes"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Scene 3 interaction explanation"), { target: { value: "A stack follows last in, first out order." } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/lesson-drafts/draft-1"),
      expect.objectContaining({ method: "PATCH", credentials: "include" }),
    ));
    const patchCall = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === "PATCH");
    const saved = JSON.parse(String((patchCall?.[1] as RequestInit | undefined)?.body));
    expect(saved.storyboard.scenes[2].interaction).toMatchObject({
      type: "single_choice", prompt: "Which item is popped first?", options: ["A", "B", "C"],
      correctOptionIndices: [1], explanation: "A stack follows last in, first out order.",
      allowRetry: true, maxAttempts: 3,
    });
  });
  it("adds, duplicates, reorders and deletes scenes while protecting the final checkpoint", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) return response({ draft });
      if (url.pathname === "/admin/lesson-drafts/draft-1" && init?.method === "PATCH") return response({ ok: true, draft });
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Delete Scene 2" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Scene 2 animation action"), { target: { value: "camera_transform" } });
    expect(screen.getByLabelText("Scene 2 animation action")).toHaveValue("camera_transform");
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Scene 2" }));
    expect(screen.getByLabelText("Scene 2 animation action")).toHaveValue("reveal_step");
    expect(screen.getByRole("heading", { name: "4 scenes" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scene 3 title")).toHaveValue("Push");

    fireEvent.click(screen.getByRole("button", { name: "Move Scene 2 earlier" }));
    expect(screen.getByLabelText("Scene 1 title")).toHaveValue("Push");
    expect(screen.getByLabelText("Scene 2 title")).toHaveValue("Stack");

    fireEvent.click(screen.getByRole("button", { name: "Add scene" }));
    expect(screen.getByRole("heading", { name: "5 scenes" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scene 4 title")).toHaveValue("New visual scene");

    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Delete Scene 4" }));
    expect(screen.getByRole("heading", { name: "4 scenes" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scene 4 title")).toHaveValue("Recall");

    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/lesson-drafts/draft-1"),
      expect.objectContaining({ method: "PATCH", credentials: "include" }),
    ));
    const patchCall = fetchMock.mock.calls.find(call => (call[1] as RequestInit | undefined)?.method === "PATCH");
    const saved = JSON.parse(String((patchCall?.[1] as RequestInit | undefined)?.body));
    expect(saved.storyboard.scenes).toHaveLength(4);
    expect(saved.storyboard.scenes[3].sceneType).toBe("checkpoint");
  });
  it("opens the published asset browser from Lesson Studio", async () => {
    const asset = {
      id: 7, assetId: "diagram_stack", sceneId: "scene_1", role: "VECTOR",
      objectKey: "lessons/stack/v1/diagram.svg", mimeType: "image/svg+xml", sizeBytes: 512,
      sha256: "b".repeat(64), locale: "en-IN", name: "Stack diagram",
      description: "A visual of the stack data structure", tags: ["stack"],
      creator: "ArcTester", source: "Original", license: "CC BY 4.0",
      licenseUrl: "https://example.org/license", versionLabel: "1.0", renderer: "SVG",
      supportedActions: ["reveal_step"], altText: "Stack with three items", voice: null, model: null,
      lessonVersion: { version: 1, lessonDraft: { id: "lesson-1", title: "Stack basics", subject: "CSE", topic: "Stacks" } },
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts") return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-assets") return response({ assets: [asset], total: 1, limit: 25, offset: 0, hasMore: false, truncated: false });
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);

    fireEvent.click(await screen.findByRole("button", { name: "Browse published assets" }));
    expect(await screen.findByRole("heading", { name: "Lesson asset library" })).toBeInTheDocument();
    expect(await screen.findByText("Stack diagram")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/admin/lesson-assets?"), expect.objectContaining({ credentials: "include" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide asset library" }));
    expect(screen.queryByRole("heading", { name: "Lesson asset library" })).not.toBeInTheDocument();
  });


  it("creates a starter draft and opens the visual authoring tools without a JSON upload", async () => {
    let createdDraft = draft;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts" && (!init?.method || init.method === "GET")) {
        return response({ drafts: createdDraft ? [createdDraft] : [] });
      }
      if (url.pathname === "/admin/lesson-drafts/import" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        createdDraft = {
          ...draft,
          title: body.title,
          scriptJson: JSON.stringify(body.script),
          storyboardJson: JSON.stringify(body.storyboard),
        };
        return response({ ok: true, draft: createdDraft }, 201);
      }
      if (url.pathname === "/admin/lesson-drafts/draft-1" && (!init?.method || init.method === "GET")) {
        return response({ draft: createdDraft });
      }
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonStudio />);

    expect(screen.getByText("Visual scene builder")).toBeInTheDocument();
    expect(screen.getByText("Timeline & motion")).toBeInTheDocument();
    expect(screen.getByText("Audio & captions")).toBeInTheDocument();
    expect(screen.getByText("Checkpoints & assets")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Create starter lesson" }));

    expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();
    expect(screen.getByText("Advanced JSON editors · optional")).toBeInTheDocument();
    expect(screen.getByLabelText("Scene 2 title")).toHaveValue("Explain with steps");
    expect(screen.getByRole("region", { name: "Scene 2 animation preview" })).toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: "Narration waveform editor" })).toHaveLength(3);
    expect(screen.getByRole("region", { name: "Scene 3 checkpoint interaction editor" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scene 3 interaction type")).toHaveValue("single_choice");
    const interactionType = screen.getByLabelText("Scene 3 interaction type");
    fireEvent.change(interactionType, { target: { value: "matching" } });
    expect(screen.getByLabelText("Scene 3 matching prompts")).toBeInTheDocument();
    expect(screen.getByLabelText("Scene 3 interaction options")).toBeInTheDocument();
    fireEvent.change(interactionType, { target: { value: "parameter_change" } });
    expect(screen.getByLabelText("Scene 3 parameter target value")).toHaveValue(5);
    fireEvent.change(interactionType, { target: { value: "trace" } });
    expect(screen.getByLabelText("Scene 3 trace variables")).toHaveValue("x");
    expect(screen.getByLabelText("Scene 3 trace expected state")).toHaveValue("1");
    const importCall = fetchMock.mock.calls.find(call => String(call[0]).includes("/admin/lesson-drafts/import"));
    const imported = JSON.parse(String((importCall?.[1] as RequestInit | undefined)?.body));
    expect(imported).toMatchObject({ title: "New lesson · edit me", subject: "Computer Science", topic: "New topic" });
    expect(imported.storyboard.scenes).toHaveLength(3);
  });



  it("exports the selected draft as a downloadable import-compatible package", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/admin/lesson-drafts") return response({ drafts: [draft] });
      if (url.pathname === "/admin/lesson-drafts/draft-1") return response({ draft });
      if (url.pathname === "/admin/lesson-drafts/draft-1/export") {
        return response({ ok: true, lessonPackage: { title: script.title, subject: "Computer Science", topic: "Stacks", script, storyboard } });
      }
      return response({ error: "Unexpected test request" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalAnchorClick = HTMLAnchorElement.prototype.click;
    const createObjectURL = vi.fn(() => "blob:lesson-package");
    const revokeObjectURL = vi.fn();
    const anchorClick = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    HTMLAnchorElement.prototype.click = anchorClick;
    try {
      render(<AdminLessonStudio />);
      fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
      expect(await screen.findByRole("heading", { name: "Review lesson draft" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Export lesson package" }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/admin/lesson-drafts/draft-1/export"),
        expect.objectContaining({ credentials: "include" }),
      ));
      expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
      expect(anchorClick).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:lesson-package");
      expect(await screen.findByText(/Lesson package exported/)).toBeInTheDocument();
    } finally {
      if (originalCreateObjectURL) Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
      else delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
      if (originalRevokeObjectURL) Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
      else delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
      HTMLAnchorElement.prototype.click = originalAnchorClick;
    }
  });

});