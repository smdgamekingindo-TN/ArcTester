import { expect, it, vi } from "vitest";
import { sessionBase } from "./sessionApi";
import { createApiClient } from "./apiClient";

it("keeps login, admin and student requests on the production cookie origin", async () => {
  const fetcher = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) => new Response("{}"));
  const api = createApiClient(sessionBase(true, "https://arctester.onrender.com"), fetcher);
  for (const path of ["/auth/login", "/admin/questions", "/admin/lesson-drafts", "/lessons"]) {
    await api(path);
    expect(fetcher).toHaveBeenLastCalledWith("/api" + path, expect.objectContaining({credentials:"include"}));
  }
  expect(sessionBase(false, "http://localhost:4000/")).toBe("http://localhost:4000");
});
