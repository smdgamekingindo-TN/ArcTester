import { fireEvent, render, screen, within } from "@testing-library/react";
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
  it("uses the five-section ArcDock as the student navigation instead of a duplicate sidebar", () => {
    render(<StudentNavigation {...props} />);
    expect(screen.getByRole("navigation", { name: "Student navigation" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Student workspace" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const main = screen.getByRole("group", { name: "Semicircular navigation" });
    for (const label of ["Dashboard", "Learning", "Exams", "Progress", "Account"]) {
      expect(within(main).getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("opens the curved Exams ring and navigates to Practice", () => {
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    fireEvent.click(screen.getByRole("button", { name: "Exams" }));
    const destinations = screen.getByRole("group", { name: "Semicircular navigation" });
    fireEvent.click(within(destinations).getByRole("button", { name: "Practice" }));
    expect(setActivePage).toHaveBeenCalledWith("practice");
    expect(screen.getByRole("button", { name: "Open ArcDock" })).toBeInTheDocument();
  });

  it("exposes learning destinations in the second curved ring", () => {
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    fireEvent.click(screen.getByRole("button", { name: "Learning" }));
    fireEvent.click(screen.getByRole("button", { name: "Coming soon" }));
    expect(setActivePage).toHaveBeenCalledWith("coming-soon");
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
