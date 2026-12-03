import { LessonScriptSchema, LessonStoryboardSchema } from "./lessonGeneration.js";

/** Canonical server-side lesson validation shared by visual admin and Admin MCP. */
export function validateLessonAuthoringContent(scriptValue: unknown, storyboardValue: unknown) {
  const script = LessonScriptSchema.parse(scriptValue);
  const storyboard = LessonStoryboardSchema.parse(storyboardValue);
  return {
    script,
    storyboard,
    metrics: {
      sceneCount: storyboard.scenes.length,
      timelineActionCount: storyboard.scenes.reduce((count, scene) => count + scene.timeline.length, 0),
      durationMs: storyboard.scenes.reduce((sum, scene) => sum + scene.durationMs, 0),
      interactiveCheckpointCount: storyboard.scenes.filter((scene) => scene.sceneType === "checkpoint" && !!scene.interaction).length,
    },
  };
}

export function validateLessonAuthoringJson(scriptJson: string, storyboardJson: string) {
  return validateLessonAuthoringContent(
    JSON.parse(scriptJson) as unknown,
    JSON.parse(storyboardJson) as unknown,
  );
}
