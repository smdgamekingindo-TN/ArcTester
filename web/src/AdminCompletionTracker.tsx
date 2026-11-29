import { useMemo, useState } from "react";
import "./AdminCompletionTracker.css";

type Status = "Done" | "In progress" | "Not started";
type WorkItem = { id: string; area: string; title: string; points: number; status: Status; evidence: string };

const items: WorkItem[] = [
  { id: "P-01", area: "Platform", title: "Core student practice, question bank, exam, progress and admin workflows", points: 8, status: "Done", evidence: "Existing roadmap Phases 0–8 implemented" },
  { id: "P-02", area: "Platform", title: "Release audit, hosted smoke, real-account and physical-device acceptance", points: 5, status: "In progress", evidence: "Hosted/manual acceptance evidence remains outstanding" },
  { id: "L-01", area: "Lesson runtime", title: "Deterministic timeline, scene playback and four motion primitives", points: 5, status: "Done", evidence: "Implemented on main" },
  { id: "L-02", area: "Lesson authoring", title: "Visual keyframe editor, timed caption authoring and playback", points: 5, status: "Done", evidence: "Foundational editor implemented" },
  { id: "L-03", area: "Lesson delivery", title: "Private versioned package delivery and web/mobile student playback", points: 5, status: "Done", evidence: "Package-first delivery implemented" },
  { id: "L-04", area: "Offline lessons", title: "Account-scoped lesson content/audio, checksum validation and offline catalog/playback", points: 5, status: "Done", evidence: "PRs #271–#274 merged; Android CI passed" },
  { id: "L-05", area: "Animation", title: "Additional declarative primitives, transitions and deterministic cross-scene seeking", points: 5, status: "Not started", evidence: "Shape morph, path draw and camera controls remain planned" },
  { id: "L-06", area: "Audio", title: "Waveform editing and robust audio-clock/timeline synchronization", points: 5, status: "Not started", evidence: "Needs real-device drift validation" },
  { id: "L-07", area: "Assets", title: "Searchable asset registry with source, license, version, hash and accessibility metadata", points: 5, status: "Not started", evidence: "Use existing storage; avoid a new database without need" },
  { id: "L-08", area: "Interactions", title: "Reusable prediction, trace, matching/order, parameter-change and feedback interactions", points: 8, status: "Not started", evidence: "Must reuse server-owned progress/mastery" },
  { id: "L-09", area: "Studio", title: "End-to-end authoring, preview, validation, export/import and publish/rollback", points: 8, status: "Not started", evidence: "Current editor is not yet a complete production studio" },
  { id: "L-10", area: "Admin/MCP", title: "Shared visual-admin and MCP authoring, validation, review and publishing services", points: 8, status: "Not started", evidence: "Same schemas, validators, authorization and audit trail" },
  { id: "L-11", area: "Content", title: "Complete and review one Stack or Queue vertical-slice lesson", points: 5, status: "Not started", evidence: "5–8 scenes, reviewed narration and at least 3 checkpoints" },
  { id: "L-12", area: "Content", title: "Expand reviewed ECET CSE lesson templates and subject coverage", points: 8, status: "Not started", evidence: "Scale after the first vertical slice is accepted" },
  { id: "L-13", area: "Quality", title: "Low-end Android, slow-network, offline, accessibility and reduced-motion acceptance", points: 5, status: "Not started", evidence: "Document automated and physical-device results" },
  { id: "L-14", area: "Learning", title: "Mastery-linked recommendations and learning-outcome evaluation", points: 8, status: "Not started", evidence: "Do not claim adaptive learning before evaluation" },
];

const statusColor: Record<Status, string> = { Done: "#16865b", "In progress": "#b7791f", "Not started": "var(--text-muted, #788397)" };

export default function AdminCompletionTracker() {
  const [filter, setFilter] = useState<"All" | Status>("All");
  const [rate, setRate] = useState(4);
  const totals = useMemo(() => {
    const total = items.reduce((sum, item) => sum + item.points, 0);
    const done = items.filter((item) => item.status === "Done").reduce((sum, item) => sum + item.points, 0);
    const active = items.filter((item) => item.status === "In progress").reduce((sum, item) => sum + item.points, 0);
    return { total, done, active, remaining: total - done, percent: Math.round((done / total) * 100) };
  }, []);
  const filtered = filter === "All" ? items : items.filter((item) => item.status === filter);
  const weeksFast = Math.ceil(totals.remaining / 5);
  const weeksSlow = Math.ceil(totals.remaining / 3);
  const dateAfterWeeks = (weeks: number) => {
    const date = new Date();
    date.setDate(date.getDate() + weeks * 7);
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  };
  return (
    <section className="admin-completion-tracker">
      <div className="admin-hero"><div><p className="eyebrow">PROJECT DELIVERY</p><h1>ArcTester completion</h1><p>Verified progress across the platform release audit and Animated Learning Engine roadmap.</p></div><a className="text-button" href="https://github.com/smdgamekingindo-TN/ArcTester/blob/main/docs/ARCTESTER_COMPLETION_TRACKER.md" target="_blank" rel="noreferrer">Open tracker document ↗</a></div>
      <div className="admin-stat-grid">
        <article><span>Verified completion</span><b>{totals.percent}%</b><small>{totals.done} of {totals.total} effort points done</small></article>
        <article><span>In progress</span><b>{totals.active}</b><small>Effort points currently active</small></article>
        <article><span>Remaining effort</span><b>{totals.remaining}</b><small>Includes active and not-started work</small></article>
        <article><span>Estimated finish</span><b>{dateAfterWeeks(weeksFast)} – {dateAfterWeeks(weeksSlow)}</b><small>Planning range at 3–5 points per week</small></article>
      </div>
      <section className="admin-panel">
        <div className="admin-panel-head"><div><p className="eyebrow">OVERALL DELIVERY</p><h2>{totals.percent}% verified</h2></div><span>{items.filter((item) => item.status === "Done").length} / {items.length} work items done</span></div>
        <div role="progressbar" aria-label="Verified ArcTester completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={totals.percent} style={{ height: 12, borderRadius: 999, background: "var(--border, #dce1e8)", overflow: "hidden" }}><div style={{ width: totals.percent + "%", height: "100%", background: "#16865b", borderRadius: 999 }} /></div>
        <p className="muted">Forecast is calculated from remaining effort points, not calendar promises. Current planning assumption: 3–5 points per week. Adjust the rate to see how the date range changes.</p>
        <label htmlFor="completion-rate">Planning velocity: {rate} points/week</label>
        <input id="completion-rate" type="range" min="1" max="10" value={rate} onChange={(event) => setRate(Number(event.target.value))} />
        <p><strong>At {rate} points/week:</strong> about {Math.ceil(totals.remaining / rate)} weeks, around {dateAfterWeeks(Math.ceil(totals.remaining / rate))}. This is an assumption until actual weekly throughput is measured.</p>
      </section>
      <section className="admin-panel">
        <div className="admin-panel-head"><div><p className="eyebrow">TASK BREAKDOWN</p><h2>What is left</h2></div><select aria-label="Filter work items" value={filter} onChange={(event) => setFilter(event.target.value as "All" | Status)}><option>All</option><option>In progress</option><option>Not started</option><option>Done</option></select></div>
        <div className="completion-task-list">{filtered.map((item) => <article key={item.id} className="completion-task">
          <div><span className="completion-task-id">{item.id} · {item.area}</span><strong>{item.title}</strong><small>{item.evidence}</small></div>
          <div className="completion-task-meta"><span style={{ color: statusColor[item.status], fontWeight: 700 }}>{item.status}</span><small>{item.points} pts</small></div>
        </article>)}</div>
      </section>
      <p className="muted">A task counts as done only after implementation, exact-head CI, merge to main, and any required manual acceptance. Last reconciled: 29 Nov 2026. Tracker scope and estimates are documented in the repository.</p>
    </section>
  );
}
