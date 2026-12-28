import { useState } from "react";
export type AdminBankQuestion = { id: number; subject: string; topic: string; text: string; options: string[]; correctIndex: number; explanation: string; source: string; difficulty: string; questionType?: string; promptData?: Record<string, unknown>; answerData?: Record<string, unknown>; reviewStatus?: "DRAFT" | "APPROVED" | "REJECTED" | "DELETED"; audienceScope?: "ALL" | "COLLEGE" | "BRANCH" | "STUDENTS"; targetCollegeCode?: string | null; targetCollegeName?: string | null; targetBranchCode?: string | null; targetBranchName?: string | null; targetStudentIdsJson?: string | null; createdBy?: { id: number; email: string } | null };
export type QuestionReviewProgress = { subjects: Array<{ subject: string; paperQuota: number; requiredQuota: number; drafted: number; approved: number; rejected: number; deleted?: number; remaining: number }>; totals: { drafted: number; approved: number; rejected: number; deleted?: number; requiredQuota: number; remaining: number } };
export type AdminQuestionCatalogSubject = { id: number; name: string; count: number; topics: { id: number; name: string; _count: { questions: number } }[] };
type Topic = { id: number; name: string; _count: { questions: number } };
function questionAudienceLabel(question: AdminBankQuestion): string {
  if (question.audienceScope === "COLLEGE") return "College · " + (question.targetCollegeName || question.targetCollegeCode || "target missing");
  if (question.audienceScope === "BRANCH") return "Branch · " + (question.targetBranchName || question.targetBranchCode || "target missing") + (question.targetCollegeName || question.targetCollegeCode ? " · " + (question.targetCollegeName || question.targetCollegeCode) : " · all colleges");
  if (question.audienceScope === "STUDENTS") {
    try { const ids = JSON.parse(question.targetStudentIdsJson ?? "[]"); return "Selected students · " + (Array.isArray(ids) ? ids.length + " account(s)" : "target missing"); }
    catch { return "Selected students · target missing"; }
  }
  return "Global · all students";
}

type AdminQuestionBankProps = {
  onSelectPage?: (ids: number[]) => void;
  loading?: boolean; failure?: string; onRetry?: () => void;
  questions: AdminBankQuestion[];
  total: number;
  page: number;
  query: string;
  subject: string;
  topic: string;
  difficulty: string;
  reviewStatus?: string;
  reviewProgress?: QuestionReviewProgress | null;
  onReviewStatusChange?: (value: string) => void;
  onReviewQuestion?: (id: number, status: "APPROVED" | "REJECTED" | "DRAFT", source: string) => void;
  onBulkReview?: (status: "APPROVED" | "REJECTED", sources: Array<{ id: number; source: string }>) => void;
  onBulkApproveScope?: (scope: { subject: string; topic?: string; difficulty?: string }) => void;
  catalog: AdminQuestionCatalogSubject[];
  filteredTopics: Topic[];
  selected: number[];
  busy: boolean;
  onQueryChange: (value: string) => void;
  onSubjectChange: (value: string) => void;
  onTopicChange: (value: string) => void;
  onDifficultyChange: (value: string) => void;
  onToggleSelected: (id: number) => void;
  onDeleteSelected: () => void;
  onBulkDifficultyChange: (difficulty: "easy" | "medium" | "hard") => void;
  onEditQuestion: (question: AdminBankQuestion) => void;
  onUpload: () => void;
  onPageChange: (page: number) => void;
};

export default function AdminQuestionBank({ onSelectPage, loading, failure, onRetry, questions, total, page, query, subject, topic, difficulty, reviewStatus = "", reviewProgress = null, onReviewStatusChange = () => {}, onReviewQuestion = () => {}, onBulkReview = () => {}, onBulkApproveScope = () => {}, catalog, filteredTopics, selected, busy, onQueryChange, onSubjectChange, onTopicChange, onDifficultyChange, onToggleSelected, onDeleteSelected, onBulkDifficultyChange, onEditQuestion, onUpload, onPageChange }: AdminQuestionBankProps) {
  const [bulkDifficulty, setBulkDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [sourceDrafts, setSourceDrafts] = useState<Record<number, string>>({});
  const pageSelected = questions.every(item => selected.includes(item.id));
  const pageCount = Math.max(1, Math.ceil(total / 25));
  const bulkReviewSources = selected.map((id) => {
    const question = questions.find((item) => item.id === id);
    return { id, source: (sourceDrafts[id] ?? question?.source ?? "").trim() };
  });
  const bulkReviewReady = selected.length > 0 && bulkReviewSources.length === selected.length &&
    bulkReviewSources.every((item) => item.source.length > 0 && item.source.toUpperCase() !== "NEEDS HUMAN REVIEW");

  function confirmDeleteSelected() {
    if (!selected.length) return;
    if (!window.confirm(reviewStatus === "DELETED" ? `Permanently delete ${selected.length} question(s) from Trash? This cannot be undone, and questions with linked history will be blocked.` : `Move ${selected.length} selected question(s) to Trash? You can restore them later.`)) return;
    onDeleteSelected();
  }
  return (
    <>
      <div className="admin-page-title"><div><p className="eyebrow">CONTENT MANAGEMENT</p><h1>Question bank</h1><p>Search, filter, inspect and curate every MCQ. Correct answers stay hidden from students.</p></div><button className="primary" onClick={onUpload}>＋ Upload questions</button></div>
      <div className="admin-toolbar bank-filters">
        <input aria-label="Search questions" placeholder="Search question text or explanation…" value={query} onChange={(event) => onQueryChange(event.target.value)} />
        <select aria-label="Filter by subject" value={subject} onChange={(event) => onSubjectChange(event.target.value)}><option value="">All subjects</option>{catalog.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select>
        <select aria-label="Filter by topic" value={topic} onChange={(event) => onTopicChange(event.target.value)}><option value="">All topics</option>{filteredTopics.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select>
        <select value={difficulty} onChange={(event) => onDifficultyChange(event.target.value)} aria-label="Filter by difficulty"><option value="">All difficulty</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
        <select value={reviewStatus} onChange={(event) => onReviewStatusChange(event.target.value)} aria-label="Filter by review status"><option value="">All review statuses</option><option value="DRAFT">Needs review</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option><option value="DELETED">Trash</option></select>
      </div>
      {(query || subject || topic || difficulty || reviewStatus) && <div className="row wrap">
        <button className="ghost" onClick={() => {
          onQueryChange(""); onSubjectChange(""); onTopicChange(""); onDifficultyChange(""); onReviewStatusChange("");
        }}>Clear filters</button>
      </div>}
      <details className="admin-panel question-review-progress" aria-label="Question review progress">
        <summary className="question-review-summary">Review progress · {reviewProgress?.totals?.drafted ?? "—"} draft · {reviewProgress?.totals?.approved ?? "—"} approved · {reviewProgress?.totals?.deleted ?? "—"} in Trash · {reviewProgress?.totals?.remaining ?? "—"} needed</summary>
        {reviewProgress?.totals && Array.isArray(reviewProgress.subjects) ? <>
          <div className="admin-stat-grid"><article><span>Drafted</span><b>{reviewProgress.totals.drafted.toLocaleString()}</b></article><article><span>Approved</span><b>{reviewProgress.totals.approved.toLocaleString()}</b></article><article><span>Required bank target</span><b>{reviewProgress.totals.requiredQuota.toLocaleString()}</b></article><article><span>Still needed</span><b>{reviewProgress.totals.remaining.toLocaleString()}</b></article></div>
          <div className="table-panel">{reviewProgress.subjects.map((item) => <div className="coverage-row" key={item.subject}><span>{item.subject}</span><b>{item.drafted} drafted · {item.approved} approved / {item.requiredQuota} required</b><small>{item.rejected} rejected · {item.deleted ?? 0} in Trash · {item.remaining} still needed</small></div>)}</div>
          <p className="question-review-progress-note">Review individual questions or approve source-valid drafts in bulk by subject or topic.</p>
        </> : <p className="muted">Review progress is loading or unavailable.</p>}
      </details>
      {!query.trim() && (!reviewStatus || reviewStatus === "DRAFT") && <section className="admin-panel bulk-approve-scope"><div><b>Bulk approve by subject or topic</b><p className="muted">Applies across all pages for the selected subject, topic and difficulty. Only drafts with a valid source are approved.</p></div><button className="primary" disabled={!subject || busy} onClick={() => onBulkApproveScope({subject, ...(topic ? {topic} : {}), ...(difficulty ? {difficulty} : {})})}>Approve matching drafts</button></section>}
      <div id="question-review-list" className="admin-panel table-panel">
        <div className="table-top"><span aria-live="polite">{loading ? "Loading questions…" : failure ? "Questions unavailable" : total.toLocaleString() + " questions found"}</span><div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {onSelectPage && questions.length > 0 && !loading && !failure && <>
            <button className="ghost" disabled={busy} onClick={() => onSelectPage(pageSelected ? [] : questions.map(q => q.id))}>
              {pageSelected ? "Clear selection" : "Select this page"}
            </button>
            <span aria-live="polite">{selected.length} selected</span>
          </>}
          <label htmlFor="bulk-question-difficulty" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0, 0, 0, 0)" }}>Selected question difficulty</label>
          <select id="bulk-question-difficulty" aria-label="Selected question difficulty" value={bulkDifficulty} onChange={(event) => setBulkDifficulty(event.target.value as "easy" | "medium" | "hard")} disabled={!selected.length || busy}>
            <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
          <button className="ghost" disabled={!selected.length || busy} onClick={() => onBulkDifficultyChange(bulkDifficulty)}>Update difficulty ({selected.length})</button><button className="ghost" title="Every selected question needs a real source. Select questions on this page and fill their source fields." disabled={!bulkReviewReady || busy} onClick={() => onBulkReview("APPROVED", bulkReviewSources)}>Approve selected</button><button className="ghost" disabled={!selected.length || busy} onClick={() => onBulkReview("REJECTED", bulkReviewSources.filter((item) => item.source))}>Reject selected</button>
          <button className="ghost danger-button" disabled={!selected.length || busy} onClick={confirmDeleteSelected}>{reviewStatus === "DELETED" ? "Permanently delete selected" : "Move selected to Trash"} ({selected.length})</button>
        </div></div>
        {loading ? <div className="empty-state" role="status">Fetching question bank…</div> :
          failure ? <div className="empty-state" role="alert"><b>Could not load the question bank</b>
            <span>{failure}</span><button className="primary" onClick={onRetry}>Retry loading questions</button></div> :
          questions.length === 0 ? <div className="empty-state"><b>No questions match these filters</b><span>Upload a question set or add the first question.</span></div> : questions.map((question) => (
          <article className="bank-question" key={question.id}>
            <input type="checkbox" aria-label={`Select question ${question.id}`} checked={selected.includes(question.id)} onChange={() => onToggleSelected(question.id)} />
            <div className="bank-q-main"><div className="bank-q-meta"><b>{question.subject}</b><span>{question.topic}</span><span className={`difficulty ${question.difficulty}`}>{question.difficulty}</span><span className="audience-scope-label">{questionAudienceLabel(question)}</span><span className="question-owner-label">Creator · {question.createdBy?.email || "Imported / unknown"}</span><span className={`status ${question.reviewStatus === "APPROVED" ? "status-used" : question.reviewStatus === "REJECTED" ? "status-expired" : question.reviewStatus === "DELETED" ? "status-expired" : "status-pending"}`}>{question.reviewStatus ?? "DRAFT"}</span></div>
              <p>{question.text}</p><div className="bank-options">{question.options.map((option, index) => <span className={index === question.correctIndex ? "correct-option" : ""} key={index}>{String.fromCharCode(65 + index)}. {option}{index === question.correctIndex ? " ✓" : ""}</span>)}</div>
              {question.explanation && <small className="muted">Explanation: {question.explanation}</small>}
              <label className="question-review-source">Source (required before approval)<input aria-label={`Source for question ${question.id}`} value={(sourceDrafts[question.id] ?? question.source ?? "")} onChange={(event) => setSourceDrafts((current) => ({ ...current, [question.id]: event.target.value }))} placeholder="Add a real book, syllabus or reference source" /></label>
              <div className="row wrap">{question.reviewStatus === "DELETED" ? <button className="ghost" disabled={busy} onClick={() => onReviewQuestion(question.id, "DRAFT", (sourceDrafts[question.id] ?? question.source ?? ""))}>Restore to draft</button> : <><button className="ghost" disabled={busy || !((sourceDrafts[question.id] ?? question.source ?? "")).trim() || ((sourceDrafts[question.id] ?? question.source ?? "")).trim().toUpperCase() === "NEEDS HUMAN REVIEW"} onClick={() => onReviewQuestion(question.id, "APPROVED", (sourceDrafts[question.id] ?? question.source ?? ""))}>Approve</button><button className="ghost" disabled={busy} onClick={() => onReviewQuestion(question.id, "REJECTED", (sourceDrafts[question.id] ?? question.source ?? ""))}>Reject</button><button className="text-button edit-question" onClick={() => onEditQuestion(question)}>Edit question</button></>}</div>
            </div>
          </article>
        ))}
      </div>
      <div className="pagination"><button className="ghost" disabled={busy || page <= 1} onClick={() => onPageChange(page - 1)}>← Previous</button><span>Page {page} of {pageCount}</span><button className="ghost" disabled={busy || page >= pageCount} onClick={() => onPageChange(page + 1)}>Next →</button></div>
    </>
  );
}
