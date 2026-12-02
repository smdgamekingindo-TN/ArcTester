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
  it("keeps grouped desktop destinations available", () => {
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    const nav = screen.getByRole("navigation", { name: "Student navigation" });
    expect(within(nav).getByRole("button", { name: "Dashboard" })).toBeInTheDocument();
    const learning = within(nav).getByText("Learning resources").closest("details")!;
    fireEvent.click(within(learning).getByRole("button", { name: "Study materials" }));
    expect(setActivePage).toHaveBeenCalledWith("materials");
    const exams = within(nav).getByText("Exams & results").closest("details")!;
    fireEvent.click(within(exams).getByRole("button", { name: "Performance analytics" }));
    expect(setActivePage).toHaveBeenCalledWith("analytics");
  });

  it("opens the web ArcDock and navigates through the Exams submenu", () => {
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    const exams = screen.getByRole("button", { name: "Exams submenu" });
    expect(exams).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(exams);
    expect(exams).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Practice" }));
    expect(setActivePage).toHaveBeenCalledWith("practice");
    expect(screen.getByRole("button", { name: "Open ArcDock" })).toBeInTheDocument();
  });

  it("exposes learning destinations and the Coming Soon page in ArcDock", () => {
    const setActivePage = vi.fn();
    render(<StudentNavigation {...props} setActivePage={setActivePage} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    fireEvent.click(screen.getByRole("button", { name: "Learn submenu" }));
    const learnDestinations = screen.getByRole("group", { name: "learn destinations" });
    fireEvent.click(within(learnDestinations).getByRole("button", { name: "Coming soon" }));
    expect(setActivePage).toHaveBeenCalledWith("coming-soon");
  });

  it("shows unread notification count in the Account submenu", () => {
    render(<StudentNavigation {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Open ArcDock" }));
    fireEvent.click(screen.getByRole("button", { name: "Account submenu" }));
    expect(screen.getByRole("button", { name: /Notifications · 3/ })).toBeInTheDocument();
  });

  it("keeps the topbar notification shortcut functional", () => {
    const onOpenNotifications = vi.fn();
    render(<StudentNavigation {...props} onOpenNotifications={onOpenNotifications} />);
    fireEvent.click(screen.getByRole("button", { name: "Open notifications, 3 unread" }));
    expect(onOpenNotifications).toHaveBeenCalled();
  });
});
