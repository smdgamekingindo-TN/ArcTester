import { describe, expect, it } from "vitest";
import { evaluateLessonInteraction, evaluateParameterChange, evaluateTraceState, LessonInteractionSchema, restoreLessonInteraction, splitLessonInteraction } from "./lessonInteractions.js";

const base = {
  type: "single_choice" as const,
  prompt: "Which item is at the top of the stack?",
  options: ["A", "B", "C"],
  correctOptionIndices: [1],
  explanation: "A stack follows last in, first out order.",
  hint: "Think about the most recently pushed item.",
  allowRetry: true,
  maxAttempts: 3,
};

describe("declarative lesson interactions", () => {
  it("validates supported checkpoint interaction types and defaults retry settings", () => {
    const parsed = LessonInteractionSchema.parse({ ...base, type: "true_false", options: ["True", "False"] });
    expect(parsed.maxAttempts).toBe(3);
    expect(parsed.allowRetry).toBe(true);
    expect(LessonInteractionSchema.safeParse({ ...base, type: "true_false" }).success).toBe(false);
  });

  it("validates and evaluates trace and parameter-change checkpoints as single-answer tasks", () => {
    const trace = LessonInteractionSchema.parse({ ...base, type: "trace" });
    expect(trace.type).toBe("trace");
    expect(evaluateLessonInteraction(trace, [1], 1).correct).toBe(true);
    expect(evaluateLessonInteraction(trace, [0], 1).correct).toBe(false);
    const parameter = LessonInteractionSchema.parse({
      ...base,
      type: "parameter_change",
      parameterControl: { name: "capacity", min: 1, max: 20, step: 1, initialValue: 4, targetValue: 8, tolerance: 0, unit: "items" },
    });
    expect(evaluateParameterChange(parameter, 8, 1).correct).toBe(true);
    expect(evaluateParameterChange(parameter, 7, 1).correct).toBe(false);
    expect(evaluateParameterChange(parameter, 21, 1)).toEqual({ correct: false, canRetry: true, attemptsRemaining: 2 });
    expect(LessonInteractionSchema.safeParse({ ...base, type: "parameter_change" }).success).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...base, type: "parameter_change", parameterControl: { name: "capacity", min: 10, max: 1, step: 1, initialValue: 4, targetValue: 8 } }).success).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...base, parameterControl: { name: "capacity", min: 1, max: 20, step: 1, initialValue: 4, targetValue: 8 } }).success).toBe(false);
  });

  it("validates structured trace-state controls and grades values in variable order", () => {
    const trace = LessonInteractionSchema.parse({
      ...base,
      type: "trace",
      traceControl: {
        variables: ["top", "size"],
        initialState: ["A", "1"],
        expectedState: ["B", "2"],
      },
    });
    expect(evaluateTraceState(trace, ["B", "2"], 1)).toEqual({ correct: true, canRetry: false, attemptsRemaining: 2 });
    expect(evaluateTraceState(trace, ["A", "2"], 1)).toEqual({ correct: false, canRetry: true, attemptsRemaining: 2 });
    expect(evaluateTraceState(trace, ["B"], 2)).toEqual({ correct: false, canRetry: true, attemptsRemaining: 1 });
    // Legacy trace checkpoints without structured state controls remain valid.
    expect(LessonInteractionSchema.safeParse({ ...base, type: "trace" }).success).toBe(true);
    expect(LessonInteractionSchema.safeParse({ ...base, type: "trace", traceControl: { variables: ["top", "top"], initialState: ["A", "1"], expectedState: ["B", "2"] } }).success).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...base, type: "trace", traceControl: { variables: ["top", "size"], initialState: ["A"], expectedState: ["B", "2"] } }).success).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...base, traceControl: { variables: ["top"], initialState: ["A"], expectedState: ["B"] } }).success).toBe(false);
  });

  it("rejects duplicate, missing and out-of-range answer keys", () => {
    expect(LessonInteractionSchema.safeParse({ ...base, correctOptionIndices: [1, 1] }).success).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...base, correctOptionIndices: [8] }).success).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...base, type: "ordering", correctOptionIndices: [1] }).success).toBe(false);
  });

  it("evaluates single and multiple choice independently of selection order", () => {
    const multiple = LessonInteractionSchema.parse({ ...base, type: "multiple_choice", correctOptionIndices: [0, 2] });
    expect(evaluateLessonInteraction(multiple, [2, 0], 1).correct).toBe(true);
    expect(evaluateLessonInteraction(multiple, [0], 1).correct).toBe(false);
  });

  it("preserves authored order for ordering tasks and enforces retry limits", () => {
    const ordering = LessonInteractionSchema.parse({ ...base, type: "ordering", correctOptionIndices: [2, 0, 1] });
    expect(evaluateLessonInteraction(ordering, [2, 0, 1], 1).correct).toBe(true);
    expect(evaluateLessonInteraction(ordering, [0, 1, 2], 2)).toEqual({ correct: false, canRetry: true, attemptsRemaining: 1 });
    expect(evaluateLessonInteraction(ordering, [0, 1, 2], 3)).toEqual({ correct: false, canRetry: false, attemptsRemaining: 0 });
  });

  it("validates one-to-one matching prompts and grades answers in prompt order", () => {
    const matching = LessonInteractionSchema.parse({
      ...base,
      type: "matching",
      matchingPrompts: ["Push", "Pop", "Peek"],
      options: ["Remove top", "Read top", "Add item"],
      correctOptionIndices: [2, 0, 1],
    });
    expect(evaluateLessonInteraction(matching, [2, 0, 1], 1).correct).toBe(true);
    expect(evaluateLessonInteraction(matching, [0, 2, 1], 1).correct).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...matching, correctOptionIndices: [2, 2, 1] }).success).toBe(false);
    expect(LessonInteractionSchema.safeParse({ ...matching, matchingPrompts: ["Only one"] }).success).toBe(false);
  });

  it("supports a no-retry checkpoint policy", () => {
    const noRetry = LessonInteractionSchema.parse({ ...base, allowRetry: false, maxAttempts: 1 });
    expect(evaluateLessonInteraction(noRetry, [0], 1).canRetry).toBe(false);
  });
});

describe("checkpoint answer-key separation", () => {
  it("removes choice and trace answers from student-visible interaction data", () => {
    const interaction = LessonInteractionSchema.parse({
      type: "trace",
      prompt: "What is the final stack state?",
      options: ["A", "B"],
      correctOptionIndices: [1],
      traceControl: { variables: ["top"], initialState: ["A"], expectedState: ["B"] },
      explanation: "The top pointer advances to the next item.",
    });
    const split = splitLessonInteraction(interaction);
    expect(split.publicInteraction).not.toHaveProperty("correctOptionIndices");
    expect(split.publicInteraction.traceControl).not.toHaveProperty("expectedState");
    expect(split.answerKey).toEqual({ correctOptionIndices: [1], traceExpectedState: ["B"] });
  });

  it("keeps numeric target values private while retaining public input bounds", () => {
    const interaction = LessonInteractionSchema.parse({
      type: "parameter_change",
      prompt: "Set the capacity to the required value.",
      options: ["Continue", "Retry"],
      correctOptionIndices: [0],
      parameterControl: { name: "capacity", min: 1, max: 20, step: 1, initialValue: 4, targetValue: 8, tolerance: 0, unit: "items" },
      explanation: "The configured capacity must match the required target.",
    });
    const split = splitLessonInteraction(interaction);
    expect(split.publicInteraction.parameterControl).toMatchObject({ min: 1, max: 20, initialValue: 4 });
    expect(split.publicInteraction.parameterControl).not.toHaveProperty("targetValue");
    expect(split.answerKey).toEqual({ correctOptionIndices: [0], parameterTargetValue: 8 });
  });
});

describe("private checkpoint grading key restoration", () => {
  it("uses the private database key instead of legacy package answer fields", () => {
    const publicInteraction = {
      type: "single_choice",
      prompt: "Which item is at the top?",
      options: ["A", "B"],
      correctOptionIndices: [0],
      explanation: "The most recently pushed item is at the top.",
      hint: "",
      allowRetry: true,
      maxAttempts: 2,
    };
    const restored = restoreLessonInteraction(publicInteraction, { correctOptionIndices: [1] });
    expect(restored.correctOptionIndices).toEqual([1]);
    expect(evaluateLessonInteraction(restored, [1], 1).correct).toBe(true);
    expect(evaluateLessonInteraction(restored, [0], 1).correct).toBe(false);
  });

  it("restores numeric and trace targets only from the private key", () => {
    const numeric = restoreLessonInteraction({
      type: "parameter_change", prompt: "Set the capacity to eight.", options: ["Continue", "Retry"],
      parameterControl: { name: "capacity", min: 1, max: 20, step: 1, initialValue: 4, tolerance: 0, unit: "items" },
      explanation: "The configured capacity must match the target.", hint: "", allowRetry: true, maxAttempts: 3,
    }, { correctOptionIndices: [0], parameterTargetValue: 8 });
    expect(numeric.type).toBe("parameter_change");
    if (numeric.type === "parameter_change" && numeric.parameterControl) {
      expect(numeric.parameterControl.targetValue).toBe(8);
    } else {
      throw new Error("Numeric interaction was not restored.");
    }

    const trace = restoreLessonInteraction({
      type: "trace", prompt: "What is the final state?", options: ["Continue", "Retry"],
      traceControl: { variables: ["top"], initialState: ["A"] },
      explanation: "The top pointer advances to B.", hint: "", allowRetry: true, maxAttempts: 3,
    }, { correctOptionIndices: [0], traceExpectedState: ["B"] });
    expect(trace.type).toBe("trace");
    if (trace.type === "trace" && trace.traceControl) expect(trace.traceControl.expectedState).toEqual(["B"]);
    else throw new Error("Trace interaction was not restored.");
  });

  it("rejects malformed or incomplete private answer keys", () => {
    expect(() => restoreLessonInteraction({
      type: "single_choice", prompt: "Choose the correct answer.", options: ["A", "B"],
      explanation: "The correct answer is B.", hint: "", allowRetry: true, maxAttempts: 3,
    }, { correctOptionIndices: [8] })).toThrow();
  });
});
