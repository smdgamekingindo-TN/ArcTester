import { z } from "zod";

/**
 * Declarative, reviewable checkpoint content. These answers are part of a
 * learning package, not a secure exam: high-stakes scoring must stay server-side.
 */
export const LessonInteractionSchema = z.object({
  type: z.enum(["single_choice", "multiple_choice", "true_false", "ordering", "predict_next_state", "trace", "parameter_change", "matching"]),
  prompt: z.string().trim().min(5).max(500),
  options: z.array(z.string().trim().min(1).max(240)).min(2).max(8),
  matchingPrompts: z.array(z.string().trim().min(1).max(240)).min(2).max(8).optional(),
  parameterControl: z.object({
    name: z.string().trim().min(1).max(80),
    min: z.number().finite().min(-1000000).max(1000000),
    max: z.number().finite().min(-1000000).max(1000000),
    step: z.number().finite().positive().max(1000000),
    initialValue: z.number().finite(),
    targetValue: z.number().finite(),
    tolerance: z.number().finite().min(0).max(1000000).default(0),
    unit: z.string().trim().max(24).default(""),
  }).strict().optional(),
  traceControl: z.object({
    variables: z.array(z.string().trim().min(1).max(80)).min(1).max(8),
    initialState: z.array(z.string().trim().max(120)).min(1).max(8),
    expectedState: z.array(z.string().trim().max(120)).min(1).max(8),
  }).strict().optional(),
  correctOptionIndices: z.array(z.number().int().min(0).max(7)).min(1).max(8),
  explanation: z.string().trim().min(10).max(1200),
  hint: z.string().trim().max(500).default(""),
  allowRetry: z.boolean().default(true),
  maxAttempts: z.number().int().min(1).max(10).default(3),
}).strict().superRefine((interaction, ctx) => {
  if (new Set(interaction.correctOptionIndices).size !== interaction.correctOptionIndices.length) {
    ctx.addIssue({ code: "custom", message: "Correct option indices must be unique.", path: ["correctOptionIndices"] });
  }
  if (interaction.correctOptionIndices.some((index) => index >= interaction.options.length)) {
    ctx.addIssue({ code: "custom", message: "Correct option indices must reference an existing option.", path: ["correctOptionIndices"] });
  }
  if (interaction.type === "single_choice" || interaction.type === "true_false" || interaction.type === "predict_next_state" || interaction.type === "trace" || interaction.type === "parameter_change") {
    if (interaction.correctOptionIndices.length !== 1) {
      ctx.addIssue({ code: "custom", message: "This interaction type requires exactly one correct option.", path: ["correctOptionIndices"] });
    }
  }
  if (interaction.type === "trace" && interaction.traceControl) {
    const control = interaction.traceControl;
    if (new Set(control.variables).size !== control.variables.length) ctx.addIssue({ code: "custom", message: "Trace variable names must be unique.", path: ["traceControl", "variables"] });
    if (control.initialState.length !== control.variables.length) ctx.addIssue({ code: "custom", message: "Initial state must provide one value for every trace variable.", path: ["traceControl", "initialState"] });
    if (control.expectedState.length !== control.variables.length) ctx.addIssue({ code: "custom", message: "Expected state must provide one value for every trace variable.", path: ["traceControl", "expectedState"] });
  } else if (interaction.type !== "trace" && interaction.traceControl !== undefined) {
    ctx.addIssue({ code: "custom", message: "Trace-state controls are only valid for trace checkpoints.", path: ["traceControl"] });
  }
  if (interaction.type === "parameter_change") {
    const control = interaction.parameterControl;
    if (!control) {
      ctx.addIssue({ code: "custom", message: "Parameter-change checkpoints require numeric parameter controls.", path: ["parameterControl"] });
    } else {
      if (control.min >= control.max) ctx.addIssue({ code: "custom", message: "Parameter minimum must be lower than maximum.", path: ["parameterControl", "min"] });
      if (control.initialValue < control.min || control.initialValue > control.max) ctx.addIssue({ code: "custom", message: "Initial value must be within the parameter range.", path: ["parameterControl", "initialValue"] });
      if (control.targetValue < control.min || control.targetValue > control.max) ctx.addIssue({ code: "custom", message: "Target value must be within the parameter range.", path: ["parameterControl", "targetValue"] });
      if (control.initialValue === control.targetValue) ctx.addIssue({ code: "custom", message: "Initial and target values must differ for a parameter-change task.", path: ["parameterControl", "targetValue"] });
      const steps = (control.targetValue - control.initialValue) / control.step;
      if (Math.abs(steps - Math.round(steps)) > 1e-8) ctx.addIssue({ code: "custom", message: "Target value must align with the configured step size.", path: ["parameterControl", "step"] });
    }
  } else if (interaction.parameterControl !== undefined) {
    ctx.addIssue({ code: "custom", message: "Parameter controls are only valid for parameter-change checkpoints.", path: ["parameterControl"] });
  }
  if (interaction.type === "true_false" && interaction.options.length !== 2) {
    ctx.addIssue({ code: "custom", message: "True/false interactions require exactly two options.", path: ["options"] });
  }
  if (interaction.type === "matching") {
    if (!interaction.matchingPrompts || interaction.matchingPrompts.length !== interaction.options.length ||
      interaction.correctOptionIndices.length !== interaction.matchingPrompts.length) {
      ctx.addIssue({ code: "custom", message: "Matching checkpoints require one right-side option and answer key for every prompt.", path: ["matchingPrompts"] });
    }
    if (new Set(interaction.correctOptionIndices).size !== interaction.correctOptionIndices.length) {
      ctx.addIssue({ code: "custom", message: "Each matching option must be used exactly once.", path: ["correctOptionIndices"] });
    }
  } else if (interaction.matchingPrompts !== undefined) {
    ctx.addIssue({ code: "custom", message: "Matching prompts are only valid for matching checkpoints.", path: ["matchingPrompts"] });
  }
  if (interaction.type === "ordering" && interaction.correctOptionIndices.length !== interaction.options.length) {
    ctx.addIssue({ code: "custom", message: "Ordering interactions must define a complete correct order.", path: ["correctOptionIndices"] });
  }
});

export const LessonPublicInteractionSchema = z.object({
  type: z.enum(["single_choice", "multiple_choice", "true_false", "ordering", "predict_next_state", "trace", "parameter_change", "matching"]),
  prompt: z.string().trim().min(5).max(500),
  options: z.array(z.string().trim().min(1).max(240)).min(2).max(8),
  matchingPrompts: z.array(z.string().trim().min(1).max(240)).min(2).max(8).optional(),
  parameterControl: z.object({
    name: z.string().trim().min(1).max(80),
    min: z.number().finite().min(-1000000).max(1000000),
    max: z.number().finite().min(-1000000).max(1000000),
    step: z.number().finite().positive().max(1000000),
    initialValue: z.number().finite(),
    tolerance: z.number().finite().min(0).max(1000000).default(0),
    unit: z.string().trim().max(24).default(""),
  }).strict().optional(),
  traceControl: z.object({
    variables: z.array(z.string().trim().min(1).max(80)).min(1).max(8),
    initialState: z.array(z.string().trim().max(120)).min(1).max(8),
  }).strict().optional(),
  explanation: z.string().trim().min(10).max(1200),
  hint: z.string().trim().max(500).default(""),
  allowRetry: z.boolean().default(true),
  maxAttempts: z.number().int().min(1).max(10).default(3),
}).strict().superRefine((interaction, ctx) => {
  if (interaction.type === "parameter_change") {
    const control = interaction.parameterControl;
    if (!control || control.min >= control.max || control.initialValue < control.min || control.initialValue > control.max) {
      ctx.addIssue({ code: "custom", message: "Parameter-change controls are invalid.", path: ["parameterControl"] });
    }
  } else if (interaction.parameterControl !== undefined) {
    ctx.addIssue({ code: "custom", message: "Parameter controls are only valid for parameter-change checkpoints.", path: ["parameterControl"] });
  }
  if (interaction.type === "trace" && interaction.traceControl) {
    if (new Set(interaction.traceControl.variables).size !== interaction.traceControl.variables.length ||
      interaction.traceControl.initialState.length !== interaction.traceControl.variables.length) {
      ctx.addIssue({ code: "custom", message: "Trace presentation controls are invalid.", path: ["traceControl"] });
    }
  } else if (interaction.type !== "trace" && interaction.traceControl !== undefined) {
    ctx.addIssue({ code: "custom", message: "Trace controls are only valid for trace checkpoints.", path: ["traceControl"] });
  }
});

export type LessonPublicInteraction = z.infer<typeof LessonPublicInteractionSchema>;

export type LessonInteraction = z.infer<typeof LessonInteractionSchema>;

export type LessonCheckpointAnswerKey = {
  correctOptionIndices: number[];
  parameterTargetValue?: number;
  traceExpectedState?: string[];
};

/**
 * Separate student-visible checkpoint presentation from grading secrets.
 * Callers must persist answerKeyJson in LessonCheckpointKey and publish only
 * publicInteraction. Never serialize the answer key into a student package.
 */
export function splitLessonInteraction(interaction: LessonInteraction): {
  publicInteraction: Omit<LessonInteraction, "correctOptionIndices"> & {
    correctOptionIndices?: never;
    parameterControl?: Omit<NonNullable<LessonInteraction["parameterControl"]>, "targetValue">;
    traceControl?: Omit<NonNullable<LessonInteraction["traceControl"]>, "expectedState">;
  };
  answerKey: LessonCheckpointAnswerKey;
} {
  const { correctOptionIndices, parameterControl, traceControl, ...publicFields } = interaction;
  const { targetValue, ...publicParameterControl } = parameterControl ?? { targetValue: undefined };
  const { expectedState, ...publicTraceControl } = traceControl ?? { expectedState: undefined };
  return {
    publicInteraction: {
      ...publicFields,
      ...(parameterControl ? { parameterControl: publicParameterControl } : {}),
      ...(traceControl ? { traceControl: publicTraceControl } : {}),
    } as Omit<LessonInteraction, "correctOptionIndices"> & {
      correctOptionIndices?: never;
      parameterControl?: Omit<NonNullable<LessonInteraction["parameterControl"]>, "targetValue">;
      traceControl?: Omit<NonNullable<LessonInteraction["traceControl"]>, "expectedState">;
    },
    answerKey: {
      correctOptionIndices: [...correctOptionIndices],
      ...(targetValue !== undefined ? { parameterTargetValue: targetValue } : {}),
      ...(expectedState !== undefined ? { traceExpectedState: [...expectedState] } : {}),
    },
  };
}

export const LessonCheckpointAnswerKeySchema = z.object({
  correctOptionIndices: z.array(z.number().int().min(0).max(7)).min(1).max(8),
  parameterTargetValue: z.number().finite().optional(),
  traceExpectedState: z.array(z.string().max(120)).min(1).max(8).optional(),
}).strict();

/** Rebuild the grading interaction using only the private database answer key. */
export function restoreLessonInteraction(publicValue: unknown, answerKeyValue: unknown): LessonInteraction {
  const publicInteraction = z.record(z.string(), z.unknown()).parse(publicValue);
  const answerKey = LessonCheckpointAnswerKeySchema.parse(answerKeyValue);
  const safeFields = { ...publicInteraction };
  delete safeFields.correctOptionIndices;
  const parameterControl = safeFields.parameterControl && typeof safeFields.parameterControl === "object"
    ? { ...(safeFields.parameterControl as Record<string, unknown>) }
    : undefined;
  const traceControl = safeFields.traceControl && typeof safeFields.traceControl === "object"
    ? { ...(safeFields.traceControl as Record<string, unknown>) }
    : undefined;
  if (parameterControl) delete parameterControl.targetValue;
  if (traceControl) delete traceControl.expectedState;
  return LessonInteractionSchema.parse({
    ...safeFields,
    correctOptionIndices: answerKey.correctOptionIndices,
    ...(parameterControl && answerKey.parameterTargetValue !== undefined
      ? { parameterControl: { ...parameterControl, targetValue: answerKey.parameterTargetValue } } : {}),
    ...(traceControl && answerKey.traceExpectedState
      ? { traceControl: { ...traceControl, expectedState: answerKey.traceExpectedState } } : {}),
  });
}

export type LessonInteractionResult = { correct: boolean; canRetry: boolean; attemptsRemaining: number };

/** Grade a numeric parameter submission against a bounded, authored target. */
export function evaluateParameterChange(
  interaction: LessonInteraction & { type: "parameter_change"; parameterControl: NonNullable<LessonInteraction["parameterControl"]> },
  submittedValue: number,
  attemptNumber: number,
): LessonInteractionResult {
  const control = interaction.parameterControl;
  const validInput = Number.isFinite(submittedValue) && submittedValue >= control.min && submittedValue <= control.max;
  const correct = validInput && Math.abs(submittedValue - control.targetValue) <= control.tolerance;
  const attemptsRemaining = Math.max(0, interaction.maxAttempts - Math.max(1, attemptNumber));
  return { correct, canRetry: !correct && interaction.allowRetry && attemptsRemaining > 0, attemptsRemaining };
}

/** Grade a structured trace-state submission in the authored variable order. */
export function evaluateTraceState(
  interaction: LessonInteraction & { type: "trace"; traceControl: NonNullable<LessonInteraction["traceControl"]> },
  submittedState: string[],
  attemptNumber: number,
): LessonInteractionResult {
  const expected = interaction.traceControl.expectedState;
  const validShape = submittedState.length === interaction.traceControl.variables.length &&
    submittedState.every((value) => typeof value === "string");
  const correct = validShape && submittedState.length === expected.length &&
    submittedState.every((value, index) => value.trim() === expected[index].trim());
  const attemptsRemaining = Math.max(0, interaction.maxAttempts - Math.max(1, attemptNumber));
  return { correct, canRetry: !correct && interaction.allowRetry && attemptsRemaining > 0, attemptsRemaining };
}

/** Compare selected option indexes without executing lesson-authored code. */
export function evaluateLessonInteraction(
  interaction: LessonInteraction,
  selectedOptionIndices: number[],
  attemptNumber: number,
): LessonInteractionResult {
  const selected = interaction.type === "ordering" || interaction.type === "matching"
    ? selectedOptionIndices
    : [...selectedOptionIndices].sort((a, b) => a - b);
  const expected = interaction.type === "ordering" || interaction.type === "matching"
    ? interaction.correctOptionIndices
    : [...interaction.correctOptionIndices].sort((a, b) => a - b);
  const correct = selected.length === expected.length && selected.every((value, index) => value === expected[index]);
  const attemptsRemaining = Math.max(0, interaction.maxAttempts - Math.max(1, attemptNumber));
  const canRetry = !correct && interaction.allowRetry && attemptsRemaining > 0;
  return { correct, canRetry, attemptsRemaining };
}
