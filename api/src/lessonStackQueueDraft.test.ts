import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseImportedLessonPackage } from "./lessonGenerationRoutes.js";

const lessonUrl = new URL("./fixtures/stacks-and-queues-vertical-slice.lesson.json", import.meta.url);

describe("Stack and Queue vertical-slice lesson draft", () => {
  it("matches the production lesson import schema", () => {
    const source = JSON.parse(readFileSync(lessonUrl, "utf8")) as unknown;
    const parsed = parseImportedLessonPackage(source);

    expect(parsed.title).toBe("Stacks and Queues");
    expect(parsed.subject).toBe("Computer Science");
    expect(parsed.storyboard.scenes).toHaveLength(6);
    expect(parsed.storyboard.scenes.filter(scene => scene.sceneType === "checkpoint")).toHaveLength(3);
    expect(parsed.storyboard.scenes.at(-1)?.sceneType).toBe("checkpoint");
    expect(parsed.script.groundingNotes).toHaveLength(3);
    expect(parsed.storyboard.scenes.every(scene => scene.narration.length >= 10)).toBe(true);
  });

  it("keeps the lesson as an unpublished source package with no review claim", () => {
    const source = readFileSync(lessonUrl, "utf8");
    expect(source).toContain("still require human review");
    expect(source).not.toContain("\"status\": \"PUBLISHED\"");
    expect(source).not.toContain("\"reviewedBy\"");
  });
});
