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

export type LessonInteraction = z.infer<typeof LessonInteractionSchema>;
export type LessonInteractionResult = { correct: boolean; canRetry: boolean; attemptsRemaining: number };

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
