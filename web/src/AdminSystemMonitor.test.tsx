import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminSystemMonitor from "./AdminSystemMonitor";

const response = {
  ok: true, databaseStatus: "ready", serverTime: "2026-11-26T00:00:00.000Z",
  servers: [{
    instanceId: "instance-1", hostname: "api-node-a", version: "0.1.0", buildSha: "abc123456789",
    startedAt: "2026-11-25T00:00:00.000Z", lastSeenAt: "2026-11-26T00:00:00.000Z", ageSeconds: 2,
    status: "healthy", cpuPercent: 12.5, rssBytes: 1048576, heapUsedBytes: 524288,
    uptimeSeconds: 3600, activeRequests: 3, requestsTotal: 1200, errorsTotal: 4,
    requestRatePerMinute: 25, p50LatencyMs: 18, p95LatencyMs: 72, dbLatencyMs: 4,
  }],
};

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("AdminSystemMonitor", () => {
  it("renders actual fleet snapshot metrics and healthy status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(response), { status: 200 })));
    render(<AdminSystemMonitor />);
    await waitFor(() => expect(screen.getByText("api-node-a")).toBeTruthy());
    expect(screen.getByText("HEALTHY")).toBeTruthy();
    expect(screen.getByText("12.5%")).toBeTruthy();
    expect(screen.getByText("72 ms")).toBeTruthy();
    expect(screen.getByRole("img", { name: "CPU 12.5 percent" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Heap 50 percent of RSS" })).toBeTruthy();
    expect(screen.getByText(/shared PostgreSQL/)).toBeTruthy();
  });

  it("shows an authorization or service error without fabricating metrics", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })));
    render(<AdminSystemMonitor />);
    await waitFor(() => expect(screen.getAllByRole("alert").some(alert => alert.textContent?.includes("Administrator access"))).toBe(true));
    expect(screen.queryByText("HEALTHY")).toBeNull();
  });

  it("supports manual refresh", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(String(input).includes("/admin/ops/servers") ? response : { configured: false, connected: false, folderName: "ArcTester Lesson Packages", folderUsedBytes: 0, packageFileCount: 0 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminSystemMonitor />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh metrics" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Refresh metrics" }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([input]) => String(input).includes("/admin/ops/servers"))).toHaveLength(2));
  });
});
