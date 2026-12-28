import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminQuestionBank, { type AdminBankQuestion, type AdminQuestionCatalogSubject } from "./AdminQuestionBank";

const catalog: AdminQuestionCatalogSubject[] = [{ id: 1, name: "Mathematics", count: 20, topics: [{ id: 2, name: "Algebra", _count: { questions: 20 } }] }];
const question: AdminBankQuestion = { id: 7, subject: "Mathematics", topic: "Algebra", text: "What is 2 + 2?", options: ["1", "2", "3", "4"], correctIndex: 3, explanation: "Add the two values.", source: "Practice", difficulty: "easy" };

afterEach(() => vi.unstubAllGlobals());

describe("AdminQuestionBank", () => {
  it("renders question metadata, options and the correct answer marker", () => {
    render(<AdminQuestionBank questions={[question]} total={1} page={1} query="" subject="" topic="" difficulty="" catalog={catalog} filteredTopics={catalog[0].topics} selected={[]} busy={false} onQueryChange={vi.fn()} onSubjectChange={vi.fn()} onTopicChange={vi.fn()} onDifficultyChange={vi.fn()} onToggleSelected={vi.fn()} onDeleteSelected={vi.fn()} onBulkDifficultyChange={vi.fn()} onEditQuestion={vi.fn()} onUpload={vi.fn()} onPageChange={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Question bank" })).toBeTruthy();
    expect(screen.getByText("What is 2 + 2?")).toBeTruthy();
    expect(screen.getByText("D. 4 ✓")).toBeTruthy();
    expect(screen.getByText("Explanation: Add the two values.")).toBeTruthy();
    expect(screen.getByText("Page 1 of 1")).toBeTruthy();
  });



  it("renders empty state and disables destructive actions without a selection", () => {
    render(<AdminQuestionBank questions={[]} total={0} page={1} query="" subject="" topic="" difficulty="" catalog={[]} filteredTopics={[]} selected={[]} busy={false} onQueryChange={vi.fn()} onSubjectChange={vi.fn()} onTopicChange={vi.fn()} onDifficultyChange={vi.fn()} onToggleSelected={vi.fn()} onDeleteSelected={vi.fn()} onBulkDifficultyChange={vi.fn()} onEditQuestion={vi.fn()} onUpload={vi.fn()} onPageChange={vi.fn()} />);
    expect(screen.getByText("No questions match these filters")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move selected to Trash (0)" }).hasAttribute("disabled")).toBe(true);
  });

  it("requires confirmation before deleting selected questions", () => {
    const onDeleteSelected = vi.fn();
    const confirmMock = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirmMock);
    render(<AdminQuestionBank questions={[question]} total={1} page={1} query="" subject="" topic="" difficulty="" catalog={catalog} filteredTopics={catalog[0].topics} selected={[7]} busy={false} onQueryChange={vi.fn()} onSubjectChange={vi.fn()} onTopicChange={vi.fn()} onDifficultyChange={vi.fn()} onToggleSelected={vi.fn()} onDeleteSelected={onDeleteSelected} onBulkDifficultyChange={vi.fn()} onEditQuestion={vi.fn()} onUpload={vi.fn()} onPageChange={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Move selected to Trash (1)" });
    fireEvent.click(button);
    expect(confirmMock).toHaveBeenCalledWith("Move 1 selected question(s) to Trash? You can restore them later.");
    expect(onDeleteSelected).not.toHaveBeenCalled();
    confirmMock.mockReturnValue(true);
    fireEvent.click(button);
    expect(onDeleteSelected).toHaveBeenCalledTimes(1);
  });

  it("delegates search, filters, selection, edit, upload and pagination", () => {
    const onQueryChange = vi.fn(), onSubjectChange = vi.fn(), onTopicChange = vi.fn(), onDifficultyChange = vi.fn(), onToggleSelected = vi.fn(), onEditQuestion = vi.fn(), onUpload = vi.fn(), onPageChange = vi.fn();
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
    render(<AdminQuestionBank questions={[question]} total={50} page={1} query="" subject="" topic="" difficulty="" catalog={catalog} filteredTopics={catalog[0].topics} selected={[7]} busy={false} onQueryChange={onQueryChange} onSubjectChange={onSubjectChange} onTopicChange={onTopicChange} onDifficultyChange={onDifficultyChange} onToggleSelected={onToggleSelected} onDeleteSelected={vi.fn()} onBulkDifficultyChange={vi.fn()} onEditQuestion={onEditQuestion} onUpload={onUpload} onPageChange={onPageChange} />);
    fireEvent.change(screen.getByPlaceholderText(/Search question text/), { target: { value: "force" } });
    fireEvent.change(screen.getByDisplayValue("All subjects"), { target: { value: "Mathematics" } });
    fireEvent.change(screen.getByDisplayValue("All topics"), { target: { value: "Algebra" } });
    fireEvent.change(screen.getByDisplayValue("All difficulty"), { target: { value: "hard" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select question 7" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit question" }));
    fireEvent.click(screen.getByRole("button", { name: /Upload questions/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next →" }));
    expect(onQueryChange).toHaveBeenCalledWith("force");
    expect(onSubjectChange).toHaveBeenCalledWith("Mathematics");
    expect(onTopicChange).toHaveBeenCalledWith("Algebra");
    expect(onDifficultyChange).toHaveBeenCalledWith("hard");
    expect(onToggleSelected).toHaveBeenCalledWith(7);
    expect(onEditQuestion).toHaveBeenCalledWith(question);
    expect(onUpload).toHaveBeenCalledTimes(1);
    expect(onPageChange).toHaveBeenCalledWith(2);
  });
  it("updates the selected questions to the chosen difficulty", () => {
    const onBulkDifficultyChange = vi.fn();
    render(<AdminQuestionBank questions={[question]} total={1} page={1} query="" subject="" topic="" difficulty="" catalog={catalog} filteredTopics={catalog[0].topics} selected={[7]} busy={false} onQueryChange={vi.fn()} onSubjectChange={vi.fn()} onTopicChange={vi.fn()} onDifficultyChange={vi.fn()} onToggleSelected={vi.fn()} onDeleteSelected={vi.fn()} onBulkDifficultyChange={onBulkDifficultyChange} onEditQuestion={vi.fn()} onUpload={vi.fn()} onPageChange={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Selected question difficulty" }), { target: { value: "hard" } });
    fireEvent.click(screen.getByRole("button", { name: "Update difficulty (1)" }));
    expect(onBulkDifficultyChange).toHaveBeenCalledWith("hard");
  });


  it("filters by review status, shows per-subject quota progress and supports source-gated review", () => {
    const onReviewQuestion = vi.fn();
    const onBulkReview = vi.fn();
    const progress = { subjects: [{ subject: "Mathematics", paperQuota: 50, requiredQuota: 150, drafted: 120, approved: 20, rejected: 3, remaining: 10 }], totals: { drafted: 120, approved: 20, rejected: 3, requiredQuota: 150, remaining: 10 } };
    render(<AdminQuestionBank questions={[{ ...question, reviewStatus: "DRAFT", source: "NEEDS HUMAN REVIEW" }]} total={1} page={1} query="" subject="" topic="" difficulty="" reviewStatus="DRAFT" reviewProgress={progress} catalog={catalog} filteredTopics={catalog[0].topics} selected={[7]} busy={false} onQueryChange={vi.fn()} onSubjectChange={vi.fn()} onTopicChange={vi.fn()} onDifficultyChange={vi.fn()} onReviewStatusChange={vi.fn()} onToggleSelected={vi.fn()} onDeleteSelected={vi.fn()} onBulkDifficultyChange={vi.fn()} onReviewQuestion={onReviewQuestion} onBulkReview={onBulkReview} onEditQuestion={vi.fn()} onUpload={vi.fn()} onPageChange={vi.fn()} />);
    expect(screen.getByRole("combobox", { name: "Filter by review status" })).toHaveValue("DRAFT");
    expect(screen.getByText(/120 drafted · 20 approved \/ 150 required/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Source for question 7"), { target: { value: "AP ECET CSE syllabus, Unit 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onReviewQuestion).toHaveBeenCalledWith(7, "APPROVED", "AP ECET CSE syllabus, Unit 1");
    fireEvent.click(screen.getByRole("button", { name: "Approve selected" }));
    expect(onBulkReview).toHaveBeenCalledWith("APPROVED", [{ id: 7, source: "AP ECET CSE syllabus, Unit 1" }]);
  });

});

it("offers a retry instead of treating a failed request as an empty bank", () => {
  const retry = vi.fn();
    render(<AdminQuestionBank failure="Session unavailable" onRetry={retry} questions={[]} total={0} page={1} query="" subject="" topic="" difficulty="" catalog={catalog} filteredTopics={catalog[0].topics} selected={[]} busy={false} onQueryChange={vi.fn()} onSubjectChange={vi.fn()} onTopicChange={vi.fn()} onDifficultyChange={vi.fn()} onToggleSelected={vi.fn()} onDeleteSelected={vi.fn()} onBulkDifficultyChange={vi.fn()} onEditQuestion={vi.fn()} onUpload={vi.fn()} onPageChange={vi.fn()} />);
  expect(screen.queryByText("No questions match these filters")).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:"Retry loading questions"}));
  expect(retry).toHaveBeenCalledOnce();
});

it("limits selection to visible questions even when other pages exist", () => {
  const select = vi.fn();
    render(<AdminQuestionBank onSelectPage={select} questions={[question]} total={70} page={1} query="" subject="" topic="" difficulty="" catalog={catalog} filteredTopics={catalog[0].topics} selected={[]} busy={false} onQueryChange={vi.fn()} onSubjectChange={vi.fn()} onTopicChange={vi.fn()} onDifficultyChange={vi.fn()} onToggleSelected={vi.fn()} onDeleteSelected={vi.fn()} onBulkDifficultyChange={vi.fn()} onEditQuestion={vi.fn()} onUpload={vi.fn()} onPageChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name:"Select this page"}));
  expect(select).toHaveBeenCalledWith([7]);
});
