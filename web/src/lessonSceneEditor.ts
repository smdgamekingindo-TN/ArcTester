export const MIN_LESSON_SCENES = 3;
export const MAX_LESSON_SCENES = 24;

export type EditableLessonScene = {
  sceneType: string;
  title: string;
  narration: string;
  onScreenText: string;
  durationMs: number;
};

function assertSceneCount(scenes: EditableLessonScene[]) {
  if (scenes.length < MIN_LESSON_SCENES || scenes.length > MAX_LESSON_SCENES) {
    throw new RangeError(`A lesson must contain ${MIN_LESSON_SCENES}–${MAX_LESSON_SCENES} scenes.`);
  }
}

function cloneScene<T extends EditableLessonScene>(scene: T): T {
  return JSON.parse(JSON.stringify(scene)) as T;
}

/** Add a useful editable scene immediately before the required final checkpoint. */
export function addLessonScene<T extends EditableLessonScene>(scenes: T[], scene: EditableLessonScene): T[] {
  if (scenes.length >= MAX_LESSON_SCENES) throw new RangeError("A lesson can contain at most 24 scenes.");
  const next = [...scenes];
  next.splice(Math.max(0, next.length - 1), 0, cloneScene(scene) as T);
  return next;
}

/** Duplicate a scene without sharing nested visual/timeline objects with its source. */
export function duplicateLessonScene<T extends EditableLessonScene>(scenes: T[], index: number): T[] {
  assertSceneCount(scenes);
  if (!Number.isInteger(index) || index < 0 || index >= scenes.length) throw new RangeError("Scene index is out of range.");
  if (scenes.length >= MAX_LESSON_SCENES) throw new RangeError("A lesson can contain at most 24 scenes.");
  const next = [...scenes];
  next.splice(index === scenes.length - 1 ? index : index + 1, 0, cloneScene(scenes[index]));
  return next;
}

/** Keep the required final checkpoint pinned while allowing all preceding scenes to reorder. */
export function moveLessonScene<T extends EditableLessonScene>(scenes: T[], index: number, direction: -1 | 1): T[] {
  assertSceneCount(scenes);
  const target = index + direction;
  if (!Number.isInteger(index) || index < 0 || index >= scenes.length - 1 || target < 0 || target >= scenes.length - 1) {
    return scenes;
  }
  const next = [...scenes];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Protect the final checkpoint and the lesson's only required instructional visual scene. */
export function removeLessonScene<T extends EditableLessonScene>(scenes: T[], index: number): T[] {
  assertSceneCount(scenes);
  if (!Number.isInteger(index) || index < 0 || index >= scenes.length) throw new RangeError("Scene index is out of range.");
  if (index === scenes.length - 1 && scenes[index].sceneType === "checkpoint") {
    throw new RangeError("The final checkpoint is required and cannot be removed.");
  }
  if (scenes.length <= MIN_LESSON_SCENES) throw new RangeError("A lesson must contain at least 3 scenes.");
  const scene = scenes[index];
  if ((scene.sceneType === "diagram" || scene.sceneType === "step_sequence") &&
      scenes.filter(item => item.sceneType === "diagram" || item.sceneType === "step_sequence").length <= 1) {
    throw new RangeError("Keep at least one diagram or step-sequence scene in the lesson.");
  }
  return scenes.filter((_, sceneIndex) => sceneIndex !== index);
}
