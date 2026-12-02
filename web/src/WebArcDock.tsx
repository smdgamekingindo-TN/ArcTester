import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { StudentPage } from "./StudentNavigation";
import "./WebArcDock.css";

type DockGroup = "exams" | "learn" | "account";
type DockItem = { page: StudentPage; label: string; icon: string };

const GROUPS: { id: DockGroup; label: string; icon: string }[] = [
  { id: "exams", label: "Exams", icon: "▣" },
  { id: "learn", label: "Learn", icon: "▤" },
  { id: "account", label: "Account", icon: "◉" },
];

const ITEMS: Record<DockGroup, DockItem[]> = {
  exams: [
    { page: "practice", label: "Practice", icon: "✎" },
    { page: "assignments", label: "Assigned", icon: "▣" },
    { page: "analytics", label: "Analytics", icon: "▥" },
    { page: "history", label: "History", icon: "◷" },
    { page: "ai-practice", label: "AI Practice", icon: "✧" },
    { page: "question-bank", label: "Question bank", icon: "▦" },
  ],
  learn: [
    { page: "lessons", label: "Lessons", icon: "▶" },
    { page: "path", label: "Learning path", icon: "⌁" },
    { page: "concepts", label: "Concepts", icon: "◇" },
    { page: "materials", label: "Materials", icon: "▤" },
    { page: "mastery", label: "Mastery", icon: "◎" },
    { page: "progress", label: "Progress", icon: "↗" },
    { page: "learning-summary", label: "Summary", icon: "▥" },
    { page: "rewards", label: "Rewards", icon: "✦" },
    { page: "coming-soon", label: "Coming soon", icon: "⌛" },
  ],
  account: [
    { page: "account", label: "Profile", icon: "◉" },
    { page: "settings", label: "Settings", icon: "⚙" },
    { page: "about", label: "About", icon: "ⓘ" },
    { page: "notifications", label: "Notifications", icon: "♢" },
  ],
};

function groupForPage(page: StudentPage): DockGroup | null {
  if (["practice", "assignments", "analytics", "history", "ai-practice", "question-bank"].includes(page)) return "exams";
  if (["lessons", "path", "concepts", "materials", "mastery", "progress", "learning", "learning-summary", "rewards", "coming-soon"].includes(page)) return "learn";
  if (["account", "settings", "about", "notifications"].includes(page)) return "account";
  return null;
}

type Props = {
  activePage: StudentPage;
  setActivePage: Dispatch<SetStateAction<StudentPage>>;
  unreadNotificationCount: number;
  reduceMotion: boolean;
};

export default function WebArcDock({ activePage, setActivePage, unreadNotificationCount, reduceMotion }: Props) {
  const [open, setOpen] = useState(false);
  const [submenu, setSubmenu] = useState<DockGroup | null>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setSubmenu(null);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  function close() {
    setOpen(false);
    setSubmenu(null);
  }

  function select(page: StudentPage) {
    setActivePage(page);
    close();
  }

  function toggleDock() {
    if (open) close();
    else {
      setOpen(true);
      setSubmenu(groupForPage(activePage));
    }
  }

  return (
    <div className={"web-arc-dock" + (open ? " is-open" : "") + (reduceMotion ? " reduce-motion" : "")}>
      {open ? <button className="web-arc-dock__scrim" type="button" aria-label="Close ArcDock menu" onClick={close} /> : null}
      <div className="web-arc-dock__stage" aria-label="ArcDock navigation">
        <div className="web-arc-dock__dome" aria-hidden="true" />
        {open ? (
          <>
            <div className="web-arc-dock__main" role="group" aria-label="Main navigation groups">
              <button type="button" className={"web-arc-dock__item web-arc-dock__home" + (activePage === "dashboard" ? " active" : "")} onClick={() => select("dashboard")} aria-current={activePage === "dashboard" ? "page" : undefined}>
                <span aria-hidden="true">⌂</span><small>Home</small>
              </button>
              {GROUPS.map((group) => (
                <button key={group.id} type="button" className={"web-arc-dock__item web-arc-dock__group web-arc-dock__group--" + group.id + (submenu === group.id ? " active" : "") + (groupForPage(activePage) === group.id ? " current" : "")} onClick={() => setSubmenu(current => current === group.id ? null : group.id)} aria-expanded={submenu === group.id} aria-label={group.label + " submenu"}>
                  <span aria-hidden="true">{group.icon}</span><small>{group.label}</small>
                </button>
              ))}
            </div>
            {submenu ? (
              <div className="web-arc-dock__submenu" role="group" aria-label={submenu + " destinations"}>
                {ITEMS[submenu].map(item => (
                  <button key={item.page} type="button" className={"web-arc-dock__destination" + (activePage === item.page ? " active" : "")} onClick={() => select(item.page)} aria-current={activePage === item.page ? "page" : undefined}>
                    <span aria-hidden="true">{item.icon}</span><small>{item.label}{item.page === "notifications" && unreadNotificationCount > 0 ? " · " + (unreadNotificationCount > 99 ? "99+" : unreadNotificationCount) : ""}</small>
                  </button>
                ))}
              </div>
            ) : null}
            <p className="web-arc-dock__hint">{submenu ? (GROUPS.find(group => group.id === submenu)?.label ?? "Navigation").toUpperCase() + " · SELECT A DESTINATION" : "STUDENT NAVIGATION"}</p>
          </>
        ) : null}
        <button type="button" className="web-arc-dock__toggle" onClick={toggleDock} aria-label={open ? "Close ArcDock" : "Open ArcDock"} aria-expanded={open}>
          {open ? <span aria-hidden="true">×</span> : <span aria-hidden="true">✣</span>}
        </button>
      </div>
    </div>
  );
}
