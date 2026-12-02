import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { StudentPage } from "./StudentNavigation";
import "./WebArcDock.css";

type GroupId = "home" | "learning" | "exams" | "progress" | "account";
type DockItem = { page: StudentPage; label: string; icon: string };
type DockGroup = { id: GroupId; label: string; icon: string; items: DockItem[] };

const GROUPS: DockGroup[] = [
  { id: "home", label: "Dashboard", icon: "⌂", items: [
    { page: "dashboard", label: "Dashboard", icon: "⌂" },
    { page: "notifications", label: "Alerts", icon: "♢" },
    { page: "announcements", label: "News", icon: "▣" },
  ] },
  { id: "learning", label: "Learning", icon: "▱", items: [
    { page: "path", label: "Learning path", icon: "⌁" },
    { page: "lessons", label: "Lessons", icon: "▱" },
    { page: "learning-summary", label: "Summary", icon: "▥" },
    { page: "learning", label: "Learning", icon: "▤" },
    { page: "materials", label: "Materials", icon: "▤" },
    { page: "concepts", label: "Concepts", icon: "◇" },
    { page: "coming-soon", label: "Coming soon", icon: "⌛" },
  ] },
  { id: "exams", label: "Exams", icon: "▤", items: [
    { page: "practice", label: "Practice", icon: "✎" },
    { page: "assignments", label: "Assigned", icon: "▣" },
    { page: "ai-practice", label: "AI + MCP", icon: "✧" },
    { page: "question-bank", label: "Questions", icon: "▦" },
    { page: "history", label: "History", icon: "◷" },
  ] },
  { id: "progress", label: "Progress", icon: "↗", items: [
    { page: "progress", label: "Progress", icon: "↗" },
    { page: "rewards", label: "Rewards", icon: "★" },
    { page: "analytics", label: "Analytics", icon: "▥" },
    { page: "mastery", label: "Mastery", icon: "◈" },
  ] },
  { id: "account", label: "Account", icon: "◉", items: [
    { page: "account", label: "Account", icon: "◉" },
    { page: "settings", label: "Settings", icon: "⚙" },
    { page: "about", label: "About", icon: "ⓘ" },
  ] },
];

type Props = {
  activePage: StudentPage;
  setActivePage: Dispatch<SetStateAction<StudentPage>>;
  unreadNotificationCount: number;
  reduceMotion: boolean;
};

const CX = 190;
const BASE_Y = 200;
function polar(radius: number, degrees: number): [number, number] {
  const angle = degrees * Math.PI / 180;
  return [CX + radius * Math.cos(angle), BASE_Y + radius * Math.sin(angle)];
}
function sector(outer: number, inner: number, start: number, end: number): string {
  const p1 = polar(outer, start), p2 = polar(outer, end);
  const p3 = polar(inner, end), p4 = polar(inner, start);
  const large = end - start > 180 ? 1 : 0;
  return `M ${p1[0]} ${p1[1]} A ${outer} ${outer} 0 ${large} 1 ${p2[0]} ${p2[1]} L ${p3[0]} ${p3[1]} A ${inner} ${inner} 0 ${large} 0 ${p4[0]} ${p4[1]} Z`;
}
function groupForPage(page: StudentPage): GroupId {
  return GROUPS.find(group => group.items.some(item => item.page === page))?.id ?? "home";
}

export default function WebArcDock({ activePage, setActivePage, unreadNotificationCount, reduceMotion }: Props) {
  const [open, setOpen] = useState(false);
  const [submenu, setSubmenu] = useState<GroupId | null>(null);
  const activeGroup = groupForPage(activePage);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (submenu) setSubmenu(null);
        else setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submenu]);

  function close() {
    setOpen(false);
    setSubmenu(null);
  }
  function select(page: StudentPage) {
    setActivePage(page);
    close();
  }
  function renderSegment(group: DockGroup, index: number, count: number, nested: boolean) {
    const start = 180 + index * 180 / count;
    const end = 180 + (index + 1) * 180 / count;
    const [x, y] = polar(nested ? 147.5 : 101, (start + end) / 2);
    const selected = nested ? activePage === group.items[0]?.page : submenu === group.id || (!submenu && activeGroup === group.id);
    return (
      <g
        key={group.id}
        className={"web-arc-dock__segment" + (nested ? " is-subsegment" : " is-mainsegment") + (selected ? " selected" : "")}
        role="button"
        tabIndex={open && (nested ? submenu === group.id : !submenu) ? 0 : -1}
        aria-label={group.label}
        aria-pressed={selected}
        onClick={() => nested ? select(group.items[0].page) : setSubmenu(current => current === group.id ? null : group.id)}
        onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); nested ? select(group.items[0].page) : setSubmenu(current => current === group.id ? null : group.id); } }}
      >
        <path className="web-arc-dock__segment-shape" d={sector(nested ? 175 : 120, nested ? 120 : 82, start, end)} />
        <text className="web-arc-dock__glyph" x={x} y={y - 2}>{group.icon}</text>
        <text className="web-arc-dock__caption" x={x} y={y + 11}>{group.label}</text>
      </g>
    );
  }

  return (
    <nav className={"web-arc-dock" + (open ? " is-open" : "") + (submenu ? " has-submenu" : "") + (reduceMotion ? " reduce-motion" : "")} aria-label="Student navigation">
      {open ? <button className="web-arc-dock__scrim" type="button" aria-label="Close ArcDock menu" onClick={close} /> : null}
      <div className="web-arc-dock__stage">
        <svg className="web-arc-dock__svg" viewBox="0 0 380 205" role="group" aria-label="Semicircular navigation">
          <defs>
            <linearGradient id="arc-dome-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1c3858"/><stop offset="1" stopColor="#0c192a"/></linearGradient>
            <linearGradient id="arc-sub-dome-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#244969"/><stop offset="1" stopColor="#0d1d30"/></linearGradient>
            <linearGradient id="arc-segment-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#29496b"/><stop offset="1" stopColor="#152b43"/></linearGradient>
            <linearGradient id="arc-sub-segment-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#315d82"/><stop offset="1" stopColor="#19344f"/></linearGradient>
            <linearGradient id="arc-segment-hover" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3977a7"/><stop offset="1" stopColor="#1b4569"/></linearGradient>
            <linearGradient id="arc-segment-selected" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#347fba"/><stop offset="1" stopColor="#174a75"/></linearGradient>
          </defs>
          <path className="web-arc-dock__expanded-dome" d="M 15 200 A 175 175 0 0 1 365 200 L 15 200 Z" />
          <path className="web-arc-dock__dome-shape" d="M 70 200 A 120 120 0 0 1 310 200 L 70 200 Z" />
          <path className="web-arc-dock__arc-detail" d="M 84 200 A 106 106 0 0 1 296 200" />
          <path className="web-arc-dock__arc-detail" d="M 25 200 A 165 165 0 0 1 355 200" />
          <g>{GROUPS.map((group, index) => renderSegment(group, index, GROUPS.length, false))}</g>
          {submenu ? <g className="web-arc-dock__submenu-segments">
            {GROUPS.find(group => group.id === submenu)!.items.map((item, index, items) => {
              const start = 180 + index * 180 / items.length;
              const end = 180 + (index + 1) * 180 / items.length;
              const [x, y] = polar(147.5, (start + end) / 2);
              const selected = activePage === item.page;
              return <g key={item.page} className={"web-arc-dock__segment is-subsegment" + (selected ? " selected" : "")} role="button" tabIndex={open ? 0 : -1} aria-label={item.label} aria-pressed={selected} onClick={() => select(item.page)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(item.page); } }}>
                <path className="web-arc-dock__segment-shape" d={sector(175, 120, start, end)} />
                <text className="web-arc-dock__glyph" x={x} y={y - 2}>{item.icon}</text>
                <text className="web-arc-dock__caption" x={x} y={y + 11}>{item.page === "learning-summary" ? "Summary" : item.page === "ai-practice" ? "AI + MCP" : item.page === "question-bank" ? "Questions" : item.page === "assignments" ? "Assigned" : item.page === "notifications" ? "Alerts" : item.page === "announcements" ? "News" : item.label}</text>
                {item.page === "notifications" && unreadNotificationCount > 0 ? <circle cx={x + 14} cy={y - 10} r="3" className="web-arc-dock__notification-dot" /> : null}
              </g>;
            })}
          </g> : null}
          <text className="web-arc-dock__brand" x="190" y="194">ARC DOCK</text>
        </svg>
        {open ? <p className="web-arc-dock__hint">{submenu ? GROUPS.find(group => group.id === submenu)!.label.toUpperCase() + " · SELECT A DESTINATION" : "MAIN MENU · SELECT A SECTION"}</p> : null}
        <button type="button" className="web-arc-dock__toggle" onClick={() => {
          if (open) close();
          else { setOpen(true); setSubmenu(activeGroup); }
        }} aria-label={open ? "Close ArcDock" : "Open ArcDock"} aria-expanded={open}>
          {open ? <span className="web-arc-dock__close-label">CLOSE ×</span> : <span aria-hidden="true">⌃</span>}
        </button>
      </div>
    </nav>
  );
}
