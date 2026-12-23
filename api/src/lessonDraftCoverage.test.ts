import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseImportedLessonPackage } from "./lessonGenerationRoutes.js";
import { restoreLessonInteraction, splitLessonInteraction } from "./lessonInteractions.js";

const root = new URL("../../content/lesson-drafts/", import.meta.url);
const drafts = readdirSync(root).filter(name => name.endsWith(".lesson.json")).map(name => new URL(name, root));
drafts.push(new URL("./fixtures/stacks-and-queues-vertical-slice.lesson.json", import.meta.url));

describe("unpublished teaching packages", () => {
  it("includes the vertical slice and six subject drafts", () => expect(drafts.length).toBeGreaterThanOrEqual(7));
  for (const url of drafts) {
    it("checks captions, examples, and key round trips for " + url.pathname.split("/").at(-1), () => {
      const input = JSON.parse(readFileSync(url, "utf8"));
      expect(input).not.toHaveProperty("status");
      const lesson = parseImportedLessonPackage(input);
      expect(lesson.script.groundingNotes.join(" ")).toContain("human review");
      const scenes = lesson.storyboard.scenes;
      expect(scenes.length).toBeGreaterThanOrEqual(5);
      expect(scenes.filter(s => s.interaction).length).toBeGreaterThanOrEqual(3);
      for (const scene of scenes) {
        expect(scene.captions.map(c => c.text).join(" ")).toBe(scene.narration);
        expect(scene.captions.at(-1)?.endMs).toBe(scene.durationMs);
        if (scene.sceneType === "diagram") expect(scene.timeline.length).toBeGreaterThan(0);
        if (!scene.interaction) continue;
        const { publicInteraction, answerKey } = splitLessonInteraction(scene.interaction);
        expect(publicInteraction).not.toHaveProperty("correctOptionIndices");
        expect(restoreLessonInteraction(publicInteraction, answerKey)).toEqual(scene.interaction);
        const control = scene.interaction.parameterControl;
        if (control) expect(Number(scene.interaction.options[scene.interaction.correctOptionIndices[0]])).toBe(control.targetValue);
      }
    });
  }
});
