export type AuthoringValidationIssue = { severity: "error" | "warning"; message: string };

type ValidationScene = {
  sceneType?: string;
  title?: string;
  narration?: string;
  durationMs?: number;
  captions?: { startMs?: number; endMs?: number; text?: string }[];
  interaction?: {
    type?: string;
    prompt?: string;
    options?: string[];
    explanation?: string;
    correctOptionIndices?: number[];
    matchingPrompts?: string[];
    traceControl?: { variables?: string[]; initialState?: string[]; expectedState?: string[] };
    parameterControl?: { min?: number; max?: number; step?: number; initialValue?: number; targetValue?: number; tolerance?: number };
  };
};

export function validateLessonForPublishing(scenes: ValidationScene[]): AuthoringValidationIssue[] {
  const issues: AuthoringValidationIssue[] = [];
  if (scenes.length < 3 || scenes.length > 24) {
    issues.push({ severity: "error", message: "A lesson must contain between 3 and 24 scenes." });
  }
  if (!scenes.length) return issues;

  scenes.forEach((scene, index) => {
    const label = `Scene ${index + 1}`;
    if (!scene.title?.trim()) issues.push({ severity: "error", message: `${label}: add a title.` });
    if (!scene.narration?.trim()) issues.push({ severity: "warning", message: `${label}: narration is empty.` });
    if (!Number.isFinite(scene.durationMs) || (scene.durationMs ?? 0) <= 0) {
      issues.push({ severity: "error", message: `${label}: duration must be a positive number of milliseconds.` });
    }
    for (const [captionIndex, caption] of (scene.captions ?? []).entries()) {
      if (!caption.text?.trim()) issues.push({ severity: "error", message: `${label}, caption ${captionIndex + 1}: add caption text.` });
      if (!Number.isFinite(caption.startMs) || !Number.isFinite(caption.endMs) || (caption.startMs ?? -1) < 0 || (caption.endMs ?? 0) <= (caption.startMs ?? 0) || (caption.endMs ?? 0) > (scene.durationMs ?? 0)) {
        issues.push({ severity: "error", message: `${label}, caption ${captionIndex + 1}: timing must fit inside the scene duration.` });
      }
    }
    if (scene.sceneType !== "checkpoint") return;
    const interaction = scene.interaction;
    if (!interaction) {
      issues.push({ severity: "error", message: `${label}: add a checkpoint interaction.` });
      return;
    }
    if (!interaction.prompt?.trim()) issues.push({ severity: "error", message: `${label}: checkpoint prompt is required.` });
    if (!interaction.explanation?.trim()) issues.push({ severity: "error", message: `${label}: checkpoint explanation is required.` });
    if (["single_choice", "multiple_choice", "true_false", "ordering", "predict_next_state", "matching"].includes(interaction.type ?? "")) {
      if (!Array.isArray(interaction.options) || interaction.options.length < 2 || interaction.options.some(option => !option.trim())) {
        issues.push({ severity: "error", message: `${label}: provide at least two non-empty answer options.` });
      }
      if (!Array.isArray(interaction.correctOptionIndices) || !interaction.correctOptionIndices.length || interaction.correctOptionIndices.some(value => !Number.isInteger(value) || value < 0 || value >= (interaction.options?.length ?? 0))) {
        issues.push({ severity: "error", message: `${label}: select valid correct option indexes.` });
      }
    }
    if (interaction.type === "matching" && (!interaction.matchingPrompts?.length || interaction.matchingPrompts.some(prompt => !prompt.trim()))) {
      issues.push({ severity: "error", message: `${label}: provide a non-empty prompt for every matching pair.` });
    }
    if (interaction.type === "trace") {
      const control = interaction.traceControl;
      const count = control?.variables?.length ?? 0;
      if (!count || control?.variables?.some(value => !value.trim()) || control?.initialState?.length !== count || control?.expectedState?.length !== count || control?.initialState?.some(value => !value.trim()) || control?.expectedState?.some(value => !value.trim())) {
        issues.push({ severity: "error", message: `${label}: trace variables, initial values and expected values must be complete and aligned.` });
      }
    }
    if (interaction.type === "parameter_change") {
      const control = interaction.parameterControl;
      if (!control || !Number.isFinite(control.min) || !Number.isFinite(control.max) || !Number.isFinite(control.step) || !Number.isFinite(control.initialValue) || !Number.isFinite(control.targetValue) || (control.min ?? 0) >= (control.max ?? 0) || (control.step ?? 0) <= 0 || (control.initialValue ?? Infinity) < (control.min ?? -Infinity) || (control.initialValue ?? -Infinity) > (control.max ?? Infinity) || (control.targetValue ?? Infinity) < (control.min ?? -Infinity) || (control.targetValue ?? -Infinity) > (control.max ?? Infinity)) {
        issues.push({ severity: "error", message: `${label}: parameter range, step, initial value and target value must be valid.` });
      }
    }
  });

  if (scenes[scenes.length - 1]?.sceneType !== "checkpoint") {
    issues.push({ severity: "warning", message: "The final scene is not a checkpoint; learners may finish without a final knowledge check." });
  }
  return issues;
}
