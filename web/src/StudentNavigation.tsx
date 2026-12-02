import { type Dispatch, type SetStateAction } from "react";
import FeedbackSettings from "./components/FeedbackSettings";
import WebArcDock from "./WebArcDock";

export type StudentPage =
  | "dashboard" | "path" | "lessons" | "learning-summary" | "practice" | "ai-practice"
  | "history" | "assignments" | "question-bank" | "announcements" | "notifications"
  | "account" | "settings" | "about" | "progress" | "rewards" | "analytics" | "learning"
  | "mastery" | "materials" | "concepts" | "coming-soon";

interface StudentNavigationProps {
  activePage: StudentPage;
  setActivePage: Dispatch<SetStateAction<StudentPage>>;
  unreadNotificationCount: number;
  reduceMotion: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onOpenNotifications: () => void;
  email: string;
  busy: boolean;
  onSignOut: () => void;
}

const PAGE_LABELS: Partial<Record<StudentPage, string>> = {
  dashboard: "Dashboard", path: "Learning path", lessons: "Lessons", "learning-summary": "Learning summary",
  practice: "Practice exams", "ai-practice": "AI Practice & MCP", history: "Practice history",
  assignments: "Assigned exams", "question-bank": "Question bank", announcements: "Announcements",
  notifications: "Notifications", account: "Account", settings: "Settings", about: "About & contact",
  progress: "Progress", rewards: "Rewards", analytics: "Performance analytics", learning: "Learning",
  mastery: "Mastery", materials: "Study materials", concepts: "Concepts", "coming-soon": "Coming soon",
};

export default function StudentNavigation({
  activePage, setActivePage, unreadNotificationCount, reduceMotion,
  theme, onToggleTheme, onOpenNotifications, email, busy, onSignOut,
}: StudentNavigationProps) {
  return (
    <>
      <header className="student-topbar">
        <div className="student-breadcrumb"><span>ArcTester /</span><strong>{PAGE_LABELS[activePage] ?? "Student"}</strong></div>
        <div className="student-top-actions">
          {activePage === "dashboard" ? <button type="button" className="icon-button student-notification-button" onClick={onOpenNotifications} aria-label={unreadNotificationCount > 0 ? `Open notifications, ${unreadNotificationCount} unread` : "Open notifications"} title="Notifications">♢{unreadNotificationCount > 0 ? <small>{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</small> : null}</button> : null}
          <button type="button" className="icon-button" onClick={onToggleTheme} aria-label="Toggle theme">{theme === "light" ? "☾" : "☀"}</button>
          <FeedbackSettings />
          <span className="user-email">{email}</span>
          <button className="ghost" type="button" disabled={busy} onClick={onSignOut}>Sign out</button>
        </div>
      </header>
      <WebArcDock activePage={activePage} setActivePage={setActivePage} unreadNotificationCount={unreadNotificationCount} reduceMotion={reduceMotion} />
    </>
  );
}
