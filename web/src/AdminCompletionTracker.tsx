import { useMemo, useState } from "react";
import "./AdminCompletionTracker.css";
type Status = "Done" | "In progress" | "Not started";
type WorkItem = { id: string; area: string; title: string; points: number; status: Status; evidence: string; milestone: "Release gate" | "Foundation" | "Post-launch" };
const items: WorkItem[] = [
{ id:"P-01",area:"Platform",title:"Core student practice, question bank, exam, progress and admin workflows",points:8,status:"Done",evidence:"Existing roadmap Phases 0–8 are implemented",milestone:"Release gate" },
{ id:"P-02",area:"Platform",title:"Release audit, hosted smoke, real-account and physical-device acceptance",points:5,status:"In progress",evidence:"Hosted/manual acceptance evidence remains outstanding",milestone:"Release gate" },
{ id:"L-01",area:"Lesson runtime",title:"Deterministic timeline, scene playback and four motion primitives",points:5,status:"Done",evidence:"Implemented on main",milestone:"Foundation" },
{ id:"L-02",area:"Lesson authoring",title:"Visual keyframe editor, timed caption authoring and playback",points:5,status:"Done",evidence:"Foundational editor implemented",milestone:"Foundation" },
{ id:"L-03",area:"Lesson delivery",title:"Private versioned package delivery and web/mobile student playback",points:5,status:"Done",evidence:"Package-first delivery implemented",milestone:"Foundation" },
{ id:"L-04",area:"Offline lessons",title:"Account-scoped lesson content/audio, checksum validation and offline catalog/playback",points:5,status:"Done",evidence:"PRs #271–#274 merged; Android CI passed",milestone:"Foundation" },
{ id:"L-05",area:"Animation",title:"Additional declarative primitives, transitions and deterministic cross-scene seeking",points:5,status:"Done",evidence:"PRs #276, #282, #289, #304, #326 and #327 merged shape morph, lesson-wide seek, camera authoring, path drawing and entrance transitions; mobile seek/checkpoint tests pass",milestone:"Post-launch" },
{ id:"L-06",area:"Audio",title:"Waveform editing and robust audio-clock/timeline synchronization",points:5,status:"In progress",evidence:"Waveform cue editing, keyboard seeking, audio speed and mobile seek are implemented. Check clock drift against recorded narration on devices.",milestone:"Post-launch" },
{ id:"L-07",area:"Assets",title:"Searchable asset registry with source, license, version, hash and accessibility metadata",points:5,status:"Done",evidence:"PRs #306–#311 merged registry, metadata, search API and Lesson Studio browser",milestone:"Post-launch" },
{ id:"L-08",area:"Interactions",title:"Reusable prediction, trace, matching/order, parameter-change and feedback interactions",points:8,status:"In progress",evidence:"Trace fields, numeric controls, server grading, private keys and checkpoint resume are implemented. Verify the complete interaction flow with published test content.",milestone:"Post-launch" },
{ id:"L-09",area:"Studio",title:"End-to-end authoring, preview, validation, export/import and publish/rollback",points:8,status:"Done",evidence:"PRs #331–#334 merged source export, version rollback and immutable backup export/import",milestone:"Post-launch" },
{ id:"L-10",area:"Admin/MCP",title:"Shared visual-admin and MCP authoring, validation, review and publishing services",points:8,status:"Done",evidence:"PRs #335–#339 merged shared validation/publish, MCP scope/confirmation and audit tests",milestone:"Post-launch" },
{ id:"L-11",area:"Content",title:"Complete and review one Stack or Queue vertical-slice lesson",points:5,status:"In progress",evidence:"Six scenes with captions, three checkpoints and mixed-language narration text. Subject, language, pacing and syllabus reviews remain open.",milestone:"Post-launch" },
{ id:"L-12",area:"Content",title:"Expand reviewed ECET CSE lesson templates and subject coverage",points:8,status:"In progress",evidence:"Six subject drafts are staged under content/lesson-drafts. Review the vertical slice before publishing or expanding coverage.",milestone:"Post-launch" },
{ id:"L-13",area:"Quality",title:"Low-end Android, slow-network, offline, accessibility and reduced-motion acceptance",points:5,status:"In progress",evidence:"Browser navigation, reduced motion and offline resume have automated coverage. Physical Android, screen reader and reconnect checks remain open.",milestone:"Post-launch" },
{ id:"L-14",area:"Learning",title:"Mastery-linked recommendations and learning-outcome evaluation",points:8,status:"In progress",evidence:"Recommendations use graded checkpoints and progress. Same-topic practice counts are descriptive. A student pilot remains open.",milestone:"Post-launch" },
];
const statusColor: Record<Status,string> = { Done:"#16865b","In progress":"#b7791f","Not started":"var(--text-muted, #788397)" };
export default function AdminCompletionTracker() {
const [filter,setFilter]=useState<"All"|Status>("All");
const [milestoneFilter,setMilestoneFilter]=useState<"All"|WorkItem["milestone"]>("All");
const totals=useMemo(()=>{
const sum=(list:WorkItem[],status:Status)=>list.filter(x=>x.status===status).reduce((n,x)=>n+x.points,0);
const release=items.filter(x=>x.milestone==="Release gate");
const total=items.reduce((n,x)=>n+x.points,0),done=sum(items,"Done"),releaseTotal=release.reduce((n,x)=>n+x.points,0),releaseDone=sum(release,"Done");
return {total,done,remaining:total-done,releaseTotal,releaseDone,releaseRemaining:releaseTotal-releaseDone,releasePercent:Math.round(releaseDone/releaseTotal*100),roadmapPercent:Math.round(done/total*100)};
},[]);
const filtered=items.filter(x=>(filter==="All"||x.status===filter)&&(milestoneFilter==="All"||x.milestone===milestoneFilter));
const renderItem=(item:WorkItem)=><article key={item.id} className="completion-task"><div><span className="completion-task-id">{item.id} · {item.area} · {item.milestone}</span><strong>{item.title}</strong><small>{item.evidence}</small></div><div className="completion-task-meta"><span style={{color:statusColor[item.status],fontWeight:700}}>{item.status}</span><small>{item.points} pts</small></div></article>;
return <section className="admin-completion-tracker">
<div className="admin-hero"><div><p className="eyebrow">PROJECT DELIVERY</p><h1>ArcTester completion</h1><p>First-release readiness is measured separately from optional post-launch roadmap work.</p></div><a className="text-button" href="https://github.com/smdgamekingindo-TN/ArcTester/blob/main/docs/ARCTESTER_COMPLETION_TRACKER.md" target="_blank" rel="noreferrer">Open tracker document ↗</a></div>
<div className="admin-stat-grid">
<article><span>First usable release readiness</span><b>{totals.releasePercent}%</b><small>{totals.releaseDone} of {totals.releaseTotal} release-gate points verified</small></article>
<article><span>Release gate remaining</span><b>{totals.releaseRemaining}</b><small>Only release acceptance work remains</small></article>
<article><span>Full roadmap progress</span><b>{totals.roadmapPercent}%</b><small>{totals.done} of {totals.total} total effort points done</small></article>
<article><span>Full roadmap remaining</span><b>{totals.remaining}</b><small>Includes post-launch enhancements</small></article>
</div>
<section className="admin-panel"><div className="admin-panel-head"><div><p className="eyebrow">FIRST USABLE RELEASE</p><h2>{totals.releasePercent}% release-ready</h2></div><span>{totals.releaseDone} / {totals.releaseTotal} points verified</span></div>
<div role="progressbar" aria-label="Verified first-release readiness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={totals.releasePercent} style={{height:12,borderRadius:999,background:"var(--border, #dce1e8)",overflow:"hidden"}}><div style={{width:totals.releasePercent+"%",height:"100%",background:"#16865b",borderRadius:999}}/></div>
<p className="muted">The release gate contains only P-01 and P-02. Post-launch lesson-engine features are excluded from this percentage and are not first-release blockers.</p>
<div className="completion-task-list">{items.filter(x=>x.milestone==="Release gate").map(renderItem)}</div></section>
<section className="admin-panel"><div className="admin-panel-head"><div><p className="eyebrow">FULL PRODUCT ROADMAP</p><h2>{totals.roadmapPercent}% verified</h2></div><span>{totals.done} / {totals.total} effort points done</span></div>
<p className="muted">This separate measure includes the lesson-engine foundation and post-launch capabilities. No calendar ETA is displayed: the earlier weekly-velocity assumption was not backed by measured delivery history.</p>
<div className="admin-panel-head"><h2>Task breakdown</h2><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><select aria-label="Filter milestone" value={milestoneFilter} onChange={event=>setMilestoneFilter(event.target.value as typeof milestoneFilter)}><option>All</option><option>Release gate</option><option>Foundation</option><option>Post-launch</option></select><select aria-label="Filter work items" value={filter} onChange={event=>setFilter(event.target.value as typeof filter)}><option>All</option><option>In progress</option><option>Not started</option><option>Done</option></select></div></div>
<div className="completion-task-list">{filtered.map(renderItem)}</div></section>
<p className="muted">A task counts as done only after implementation, exact-head CI, merge to main, and any required manual acceptance.</p>
</section>;
}
