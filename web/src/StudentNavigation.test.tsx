import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import StudentNavigation from "./StudentNavigation";

const props = {
  activePage: "dashboard" as const,
  setActivePage: vi.fn(),
  unreadNotificationCount: 3,
  reduceMotion: false,
  theme: "light" as const,
  onToggleTheme: vi.fn(),
  onOpenNotifications: vi.fn(),
  email: "student@example.com",
  busy: false,
  onSignOut: vi.fn(),
};

describe("StudentNavigation", () => {
  it("uses the four-section ArcDock as the student navigation instead of a duplicate sidebar", () => {
    render(<StudentNavigation {...props} />);
    expect(screen.getByRole("navigation", { name: "Student navigation" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Student workspace" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const main = screen.getByRole("group", { name: "Semicircular navigation" });
    for (const label of ["Dashboard", "Exams", "Progress", "Account"]) {
      expect(within(main).getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("keeps Study materials available separately from unfinished learning-game features", () => {
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const dock = screen.getByRole("group", { name: "Semicircular navigation" });
    fireEvent.click(within(dock).getByRole("button", { name: "Dashboard" }));
    fireEvent.click(within(dock).getByRole("button", { name: "Study materials" }));
    expect(setActivePage).toHaveBeenCalledWith("materials");
  });

  it("opens with a tap and also supports hold-drag starting from the closed launcher", () => {
    vi.useFakeTimers();
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    const toggle = screen.getByRole("button", { name: "Open ArcDock" });
    const originalDescriptor = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    let target: Element | null = null;
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => target });

    fireEvent.pointerDown(toggle, { button: 0, pointerId: 9 });
    act(() => { vi.advanceTimersByTime(450); });
    expect(screen.getByRole("button", { name: "Close ArcDock" })).toBeInTheDocument();

    const dock = screen.getByRole("group", { name: "Semicircular navigation" });
    target = within(dock).getByRole("button", { name: "Exams" });
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 200, clientY: 100 });
    act(() => { vi.advanceTimersByTime(450); });
    target = within(dock).getByRole("button", { name: "Practice" });
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 220, clientY: 80 });
    act(() => { vi.advanceTimersByTime(350); });
    expect(target).toHaveClass("is-armed");
    fireEvent.pointerUp(window, { pointerId: 9 });
    expect(setActivePage).toHaveBeenCalledWith("practice");

    if (originalDescriptor) Object.defineProperty(document, "elementFromPoint", originalDescriptor);
    else Reflect.deleteProperty(document, "elementFromPoint");
    vi.useRealTimers();
  });

  it("opens the curved Exams ring and navigates to Practice", () => {
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const destinations = screen.getByRole("group", { name: "Semicircular navigation" });
    fireEvent.click(within(destinations).getByRole("button", { name: "Exams" }));
    fireEvent.click(within(destinations).getByRole("button", { name: "Practice" }));
    expect(setActivePage).toHaveBeenCalledWith("practice");
    expect(screen.getByRole("button", { name: "Open ArcDock" })).toBeInTheDocument();
  });

  it("nests Lessons inside Dashboard", () => {
    render(<StudentNavigation {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const dock = screen.getByRole("group", { name: "Semicircular navigation" });
    expect(within(dock).queryByRole("button", { name: "Learning" })).not.toBeInTheDocument();
    expect(within(dock).queryByRole("button", { name: "Lessons" })).not.toBeInTheDocument();
    fireEvent.click(within(dock).getByRole("button", { name: "Dashboard" }));
    expect(within(dock).getByRole("button", { name: "Study materials" })).toBeInTheDocument();
    expect(within(dock).getByRole("button", { name: "Coming soon" })).toBeInTheDocument();
    expect(within(dock).getByRole("button", { name: "Lessons" })).toBeInTheDocument();
  });

  it("opens a destination after holding a section, dragging to an option, and holding before release", () => {
    vi.useFakeTimers();
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const dock = screen.getByRole("group", { name: "Semicircular navigation" });
    const exams = within(dock).getByRole("button", { name: "Exams" });
    const originalDescriptor = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => within(dock).queryByRole("button", { name: "Practice" }) });

    fireEvent.pointerDown(exams, { button: 0 });
    act(() => { vi.advanceTimersByTime(450); });
    const practice = within(dock).getByRole("button", { name: "Practice" });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 100 });
    act(() => { vi.advanceTimersByTime(350); });
    expect(practice).toHaveClass("is-armed");
    fireEvent.pointerUp(window);
    expect(setActivePage).toHaveBeenCalledWith("practice");

    if (originalDescriptor) Object.defineProperty(document, "elementFromPoint", originalDescriptor);
    else Reflect.deleteProperty(document, "elementFromPoint");
    vi.useRealTimers();
  });

  it("does not navigate if the destination is released before its hold completes", () => {
    vi.useFakeTimers();
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const dock = screen.getByRole("group", { name: "Semicircular navigation" });
    const exams = within(dock).getByRole("button", { name: "Exams" });
    const originalDescriptor = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => within(dock).queryByRole("button", { name: "Practice" }) });

    fireEvent.pointerDown(exams, { button: 0 });
    act(() => { vi.advanceTimersByTime(450); });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 100 });
    fireEvent.pointerUp(window);
    expect(setActivePage).not.toHaveBeenCalled();

    if (originalDescriptor) Object.defineProperty(document, "elementFromPoint", originalDescriptor);
    else Reflect.deleteProperty(document, "elementFromPoint");
    vi.useRealTimers();
  });

  it("cancels an armed drag when the browser sends pointercancel", () => {
    vi.useFakeTimers();
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const dock = screen.getByRole("group", { name: "Semicircular navigation" });
    const exams = within(dock).getByRole("button", { name: "Exams" });
    const originalDescriptor = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => within(dock).queryByRole("button", { name: "Practice" }) });

    fireEvent.pointerDown(exams, { button: 0, pointerId: 7 });
    act(() => { vi.advanceTimersByTime(450); });
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 200, clientY: 100 });
    act(() => { vi.advanceTimersByTime(350); });
    expect(within(dock).getByRole("button", { name: "Practice" })).toHaveClass("is-armed");
    fireEvent.pointerCancel(window, { pointerId: 7 });
    expect(setActivePage).not.toHaveBeenCalled();

    if (originalDescriptor) Object.defineProperty(document, "elementFromPoint", originalDescriptor);
    else Reflect.deleteProperty(document, "elementFromPoint");
    vi.useRealTimers();
  });

  it("shows the unread notification count on the Home ring", () => {
    render(<StudentNavigation {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(screen.getByRole("button", { name: "Alerts" })).toBeInTheDocument();
    expect(document.querySelector(".web-arc-dock__notification-dot")).toBeInTheDocument();
  });

  it("keeps the topbar notification shortcut functional", () => {
    const onOpenNotifications = vi.fn();
    render(<StudentNavigation {...props} onOpenNotifications={onOpenNotifications} />);
    fireEvent.click(screen.getByRole("button", { name: "Open notifications, 3 unread" }));
    expect(onOpenNotifications).toHaveBeenCalled();
  });
});
