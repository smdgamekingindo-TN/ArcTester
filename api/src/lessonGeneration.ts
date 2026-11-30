import { z } from "zod";
import { LessonInteractionSchema } from "./lessonInteractions.js";

export const LessonScriptSchema = z.object({
  title: z.string().trim().min(3).max(160),
  learningObjectives: z.array(z.string().trim().min(3).max(240)).min(2).max(8),
  sections: z.array(z.object({
    heading: z.string().trim().min(2).max(120),
    explanation: z.string().trim().min(20).max(3000),
    example: z.string().trim().max(1800).default(""),
    teacherCue: z.string().trim().max(500).default(""),
  }).strict()).min(2).max(12),
  keyTakeaways: z.array(z.string().trim().min(3).max(300)).min(2).max(10),
  groundingNotes: z.array(z.string().trim().min(3).max(500)).max(12).default([]),
}).strict();

const VisualSchema = z.object({
  label: z.string().trim().max(180).default(""),
  items: z.array(z.string().trim().min(1).max(180)).max(12).default([]),
  connections: z.array(z.object({
    from: z.string().trim().min(1).max(100),
    to: z.string().trim().min(1).max(100),
    label: z.string().trim().max(100).default(""),
  }).strict()).max(16).default([]),
  equation: z.string().trim().max(240).default(""),
  steps: z.array(z.string().trim().min(1).max(240)).max(10).default([]),
}).strict();

const SceneTimelineActionSchema = z.object({
  atMs: z.number().int().min(0).max(45000),
  action: z.enum(["reveal_item", "highlight_item", "reveal_step", "highlight_step", "reveal_connection", "highlight_connection", "emphasize_text", "move_item", "scale_item", "rotate_item", "fade_item", "morph_item", "pulse_item", "camera_transform"]),
  targetIndex: z.number().int().min(0).max(15).optional(),
  durationMs: z.number().int().min(100).max(10000).default(600),
  easing: z.enum(["linear", "ease_in", "ease_out", "ease_in_out"]).default("linear"),
  x: z.number().min(-500).max(500).optional(),
  y: z.number().min(-500).max(500).optional(),
  scale: z.number().min(0.1).max(4).optional(),
  rotationDeg: z.number().min(-360).max(360).optional(),
  opacity: z.number().min(0).max(1).optional(),
  shape: z.enum(["square", "rounded", "pill"]).optional(),
}).strict().superRefine((action, ctx) => {
  const needsTarget = ["reveal_item", "highlight_item", "reveal_step", "highlight_step", "reveal_connection", "highlight_connection", "move_item", "scale_item", "rotate_item", "fade_item", "morph_item", "pulse_item"].includes(action.action);
  if (needsTarget && action.targetIndex === undefined) {
    ctx.addIssue({ code: "custom", message: "This timeline action requires a target index.", path: ["targetIndex"] });
  }
  if (action.action === "emphasize_text" && action.targetIndex !== undefined) {
    ctx.addIssue({ code: "custom", message: "Text emphasis does not use a target index.", path: ["targetIndex"] });
  }
  if (action.action === "move_item" && action.x === undefined && action.y === undefined) {
    ctx.addIssue({ code: "custom", message: "Move actions require an x or y offset.", path: ["x"] });
  }
  if (action.action === "scale_item" && action.scale === undefined) {
    ctx.addIssue({ code: "custom", message: "Scale actions require a scale value.", path: ["scale"] });
  }
  if (action.action === "rotate_item" && action.rotationDeg === undefined) {
    ctx.addIssue({ code: "custom", message: "Rotate actions require a rotation value.", path: ["rotationDeg"] });
  }
  if (action.action === "fade_item" && action.opacity === undefined) {
    ctx.addIssue({ code: "custom", message: "Fade actions require an opacity value.", path: ["opacity"] });
  }
  if (action.action === "camera_transform" && action.targetIndex !== undefined) {
    ctx.addIssue({ code: "custom", message: "Camera transforms do not use an item target.", path: ["targetIndex"] });
  }
  if (action.action === "camera_transform" && action.x === undefined && action.y === undefined && action.scale === undefined) {
    ctx.addIssue({ code: "custom", message: "Camera transforms require an X offset, Y offset, or zoom value.", path: ["scale"] });
  }
  if (action.action === "camera_transform" && action.scale !== undefined && (action.scale < 0.5 || action.scale > 3)) {
    ctx.addIssue({ code: "custom", message: "Camera zoom must be between 0.5 and 3.", path: ["scale"] });
  }
  if (action.action === "morph_item" && action.shape === undefined) {
    ctx.addIssue({ code: "custom", message: "Morph actions require a target shape.", path: ["shape"] });
  }
  const allowedProperties: Record<string, string[]> = {
    reveal_item: [], highlight_item: [], reveal_step: [], highlight_step: [],
    reveal_connection: [], highlight_connection: [], emphasize_text: [],
    move_item: ["x", "y"], scale_item: ["scale"], rotate_item: ["rotationDeg"],
    fade_item: ["opacity"], morph_item: ["shape"], pulse_item: [],
    camera_transform: ["x", "y", "scale"],
  };
  for (const property of ["x", "y", "scale", "rotationDeg", "opacity", "shape"]) {
    if (action[property as keyof typeof action] !== undefined && !allowedProperties[action.action].includes(property)) {
      ctx.addIssue({
        code: "custom",
        message: property + " is not supported by this timeline action.",
        path: [property],
      });
    }
  }
  if (action.action !== "morph_item" && action.shape !== undefined) {
    ctx.addIssue({ code: "custom", message: "Shape is supported only by morph actions.", path: ["shape"] });
  }
});

const LessonCaptionSchema = z.object({
  startMs: z.number().int().min(0).max(45000),
  endMs: z.number().int().min(1).max(45000),
  text: z.string().trim().min(1).max(300),
}).strict();

export const LessonSceneSchema = z.object({
  sceneType: z.enum(["title_card", "text_reveal", "diagram", "equation", "step_sequence", "checkpoint"]),
  title: z.string().trim().min(2).max(160),
  narration: z.string().trim().min(10).max(1200),
  onScreenText: z.string().trim().max(500).default(""),
  durationMs: z.number().int().min(2500).max(45000),
  visual: VisualSchema.default({ label: "", items: [], connections: [], equation: "", steps: [] }),
  timeline: z.array(SceneTimelineActionSchema).max(48).default([]),
  captions: z.array(LessonCaptionSchema).max(100).default([]),
  interaction: LessonInteractionSchema.optional(),
}).strict().superRefine((scene, ctx) => {
  let previousCaptionEnd = -1;
  scene.captions.forEach((caption, captionIndex) => {
    if (caption.startMs >= caption.endMs || caption.endMs > scene.durationMs || caption.startMs < previousCaptionEnd) {
      ctx.addIssue({ code: "custom", message: "Captions must be ordered, non-overlapping, and end within the scene duration.", path: ["captions", captionIndex] });
    }
    previousCaptionEnd = caption.endMs;
  });
  scene.timeline.forEach((action, actionIndex) => {
    if (action.atMs >= scene.durationMs) {
      ctx.addIssue({ code: "custom", message: "Timeline actions must start before the scene ends.", path: ["timeline", actionIndex, "atMs"] });
    }
    if (action.atMs < scene.durationMs && action.atMs + action.durationMs > scene.durationMs) {
      ctx.addIssue({ code: "custom", message: "Timeline actions must finish within the scene duration.", path: ["timeline", actionIndex, "durationMs"] });
    }
    if (["reveal_item", "highlight_item", "move_item", "scale_item", "rotate_item", "fade_item", "morph_item", "pulse_item"].includes(action.action) && (action.targetIndex ?? -1) >= scene.visual.items.length) {
      ctx.addIssue({ code: "custom", message: "Timeline item actions must target a visible diagram item.", path: ["timeline", actionIndex, "targetIndex"] });
    }
    if (["move_item", "scale_item", "rotate_item", "fade_item", "morph_item", "pulse_item", "camera_transform"].includes(action.action) && scene.sceneType !== "diagram") {
      ctx.addIssue({ code: "custom", message: "Item motion actions are supported only by diagram scenes.", path: ["timeline", actionIndex, "action"] });
    }
    if (["reveal_step", "highlight_step"].includes(action.action) && (action.targetIndex ?? -1) >= scene.visual.steps.length) {
      ctx.addIssue({ code: "custom", message: "Timeline step actions must target an existing step.", path: ["timeline", actionIndex, "targetIndex"] });
    }
    if (action.action === "highlight_step" && scene.sceneType !== "step_sequence") {
      ctx.addIssue({ code: "custom", message: "Step highlight actions are supported only by step-sequence scenes.", path: ["timeline", actionIndex, "action"] });
    }
    if (["reveal_connection", "highlight_connection"].includes(action.action) && (action.targetIndex ?? -1) >= scene.visual.connections.length) {
      ctx.addIssue({ code: "custom", message: "Timeline connection actions must target an existing diagram connection.", path: ["timeline", actionIndex, "targetIndex"] });
    }
    if (["reveal_connection", "highlight_connection"].includes(action.action) && scene.sceneType !== "diagram") {
      ctx.addIssue({ code: "custom", message: "Connection actions are supported only by diagram scenes.", path: ["timeline", actionIndex, "action"] });
    }
  });
  for (let index = 1; index < scene.timeline.length; index += 1) {
    if (scene.timeline[index].atMs < scene.timeline[index - 1].atMs) {
      ctx.addIssue({
        code: "custom",
        message: "Timeline actions must be ordered by start time.",
        path: ["timeline", index, "atMs"],
      });
    }
  }
  const animatedProperties: Record<string, string[]> = {
    move_item: ["x", "y"], scale_item: ["scale"], rotate_item: ["rotationDeg"],
    fade_item: ["opacity"], morph_item: ["shape"], pulse_item: ["pulse"],
    camera_transform: ["x", "y", "scale"],
  };
  for (let currentIndex = 0; currentIndex < scene.timeline.length; currentIndex += 1) {
    const current = scene.timeline[currentIndex];
    const properties = animatedProperties[current.action] ?? [];
    for (let previousIndex = 0; previousIndex < currentIndex; previousIndex += 1) {
      const previous = scene.timeline[previousIndex];
      if (previous.action !== current.action || previous.targetIndex !== current.targetIndex) continue;
      const shared = properties.filter((property) =>
        property === "pulse" || (property === "shape"
          ? previous.shape !== undefined && current.shape !== undefined
          : typeof previous[property as keyof typeof previous] === "number" && typeof current[property as keyof typeof current] === "number"),
      );
      if (shared.length === 0) continue;
      if (current.atMs < previous.atMs + previous.durationMs && previous.atMs < current.atMs + current.durationMs) {
        ctx.addIssue({ code: "custom", message: "Animation cues for the same target and property must not overlap.", path: ["timeline", currentIndex] });
        break;
      }
    }
  }
  if (scene.interaction && scene.sceneType !== "checkpoint") {
    ctx.addIssue({ code: "custom", message: "Interactive questions are supported only in checkpoint scenes.", path: ["interaction"] });
  }
  if (scene.sceneType === "diagram" && scene.visual.items.length < 2) {
    ctx.addIssue({ code: "custom", message: "Diagram scenes need at least two visual items.", path: ["visual", "items"] });
  }
  if (scene.sceneType === "equation" && !scene.visual.equation.trim()) {
    ctx.addIssue({ code: "custom", message: "Equation scenes need an equation.", path: ["visual", "equation"] });
  }
  if (scene.sceneType === "step_sequence" && scene.visual.steps.length < 2) {
    ctx.addIssue({ code: "custom", message: "Step scenes need at least two steps.", path: ["visual", "steps"] });
  }
});

export const LessonStoryboardSchema = z.object({
  scenes: z.array(LessonSceneSchema).min(3).max(24),
}).strict().superRefine((storyboard, ctx) => {
  if (!storyboard.scenes.some((scene) => scene.sceneType === "diagram" || scene.sceneType === "step_sequence")) {
    ctx.addIssue({ code: "custom", message: "A storyboard needs at least one visual explanation scene.", path: ["scenes"] });
  }
  if (storyboard.scenes.at(-1)?.sceneType !== "checkpoint") {
    ctx.addIssue({ code: "custom", message: "The final scene must be a checkpoint.", path: ["scenes"] });
  }
  if (storyboard.scenes.reduce((sum, scene) => sum + scene.durationMs, 0) > 8 * 60 * 1000) {
    ctx.addIssue({ code: "custom", message: "A lesson timeline cannot exceed eight minutes.", path: ["scenes"] });
  }
  storyboard.scenes.forEach((scene, index) => {
    const labels = new Set(scene.visual.items);
    scene.visual.connections.forEach((connection, connectionIndex) => {
      if (!labels.has(connection.from) || !labels.has(connection.to)) {
        ctx.addIssue({ code: "custom", message: "Diagram connections must reference visible items.", path: ["scenes", index, "visual", "connections", connectionIndex] });
      }
    });
  });
});

export type LessonScript = z.infer<typeof LessonScriptSchema>;
export type LessonStoryboard = z.infer<typeof LessonStoryboardSchema>;
