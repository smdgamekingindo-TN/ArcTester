import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminLessonAssetBrowser from "./AdminLessonAssetBrowser";

const asset = {
  id: "asset-12", assetId: "audio_scene_1", sceneId: "scene_1", role: "AUDIO",
  objectKey: "lessons/stack/v1/audio.mp3", mimeType: "audio/mpeg", sizeBytes: 2048,
  sha256: "a".repeat(64), locale: "en-IN", name: "Stack narration",
  description: "Narration for the stack lesson", tags: ["stack", "audio"],
  creator: "ArcTester", source: "Original", license: "CC BY 4.0",
  licenseUrl: "https://example.org/license", versionLabel: null, renderer: "AUDIO",
  supportedActions: [], altText: null, voice: "Aria", model: "Magpie",
  lessonVersion: { version: 2, lessonDraft: { id: "lesson-1", title: "Stack basics", subject: "CSE", topic: "Stacks" } },
};

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("AdminLessonAssetBrowser", () => {
  it("loads published assets and displays searchable metadata details", async () => {
    const fetchMock = vi.fn(async () => response({ assets: [asset], total: 1, limit: 25, offset: 0, hasMore: false, truncated: false }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonAssetBrowser />);

    expect(await screen.findByText("Stack narration")).toBeInTheDocument();
    expect(screen.getByText(/Stack basics · v2 · AUDIO · audio\/mpeg/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Asset details"));
    expect(screen.getByText("lessons/stack/v1/audio.mp3")).toBeInTheDocument();
    expect(screen.getByText("Aria · Magpie")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/admin/lesson-assets?"), expect.objectContaining({ credentials: "include" }));
  });

  it("submits combined filters and paginates without losing the selected filters", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get("offset") === "25") {
        return response({ assets: [], total: 31, limit: 25, offset: 25, hasMore: false, truncated: false });
      }
      return response({ assets: [asset], total: 31, limit: 25, offset: 0, hasMore: true, truncated: false });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminLessonAssetBrowser />);
    await screen.findByText("Stack narration");
    fireEvent.change(screen.getByLabelText("Search lesson assets"), { target: { value: "stack narration" } });
    fireEvent.change(screen.getByLabelText("Filter asset role"), { target: { value: "AUDIO" } });
    fireEvent.change(screen.getByLabelText("Filter asset renderer"), { target: { value: "AUDIO" } });
    fireEvent.click(screen.getByLabelText("Only assets with a license"));
    fireEvent.click(screen.getByRole("button", { name: "Search assets" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("query=stack+narration&role=AUDIO&renderer=AUDIO&licensedOnly=true"),
      expect.anything(),
    ));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("offset=25"), expect.anything()));
    expect(screen.getByText("Page 2 · 31 matching assets")).toBeInTheDocument();
  });

  it("shows API errors without hiding the search controls", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ error: "Administrator access required." }, 403)));
    render(<AdminLessonAssetBrowser />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Administrator access required.");
    expect(screen.getByLabelText("Search lesson assets")).toBeInTheDocument();
  });
});
