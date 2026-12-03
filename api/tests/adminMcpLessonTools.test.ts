import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/index.js";
import { LessonSceneSchema } from "../src/lessonGeneration.js";
import { startTestServer, type TestServer } from "./server.js";

let server: TestServer;
let bearer = "";
function digest(value: string) { return createHash("sha256").update(value).digest("hex"); }

async function callTool(name: string, args: Record<string, unknown>) {
  const response = await fetch(server.baseUrl + "/mcp/admin", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + bearer },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = await response.json() as { result?: { content?: Array<{ text?: string }>; isError?: boolean }; error?: { message?: string } };
  if (!response.ok || body.error) throw new Error("MCP request failed (" + response.status + "): " + JSON.stringify(body));
  const text = body.result?.content?.[0]?.text ?? "";
  if (body.result?.isError) throw new Error(text);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- MCP responses are dynamically shaped and asserted per tool below.
  return JSON.parse(text) as Record<string, any>;
}

const script = {
  title: "Stack operations",
  learningObjectives: ["Explain last in, first out order", "Trace push and pop operations"],
  sections: [
    { heading: "Stack", explanation: "A stack is a linear data structure that follows last in, first out order.", example: "A stack of plates.", teacherCue: "" },
    { heading: "Push and pop", explanation: "Push adds an item to the top and pop removes the item currently at the top.", example: "Push A, then B; pop removes B.", teacherCue: "" },
  ],
  keyTakeaways: ["A stack follows LIFO order", "Push and pop operate at the top"],
  groundingNotes: ["Reviewed against the data structures syllabus."],
};
const storyboard = { scenes: [
  { sceneType: "title_card", title: "Stack", narration: "Learn how a stack stores values.", onScreenText: "Stack · LIFO", durationMs: 3000, visual: {} },
  { sceneType: "diagram", title: "Stack contents", narration: "Each item is placed above the previous item.", onScreenText: "Top of stack", durationMs: 6000, visual: { items: ["A", "B"], connections: [], label: "Stack" }, timeline: [] },
  { sceneType: "checkpoint", title: "Recall", narration: "Which item is removed first from a stack?", onScreenText: "Which item pops first?", durationMs: 3000, visual: {} },
] };

describe("administrator MCP lesson and animation authoring", () => {
  beforeAll(async () => {
    server = await startTestServer(buildApp);
    const admin = await server.db.user.create({ data: { email: "admin-mcp-lessons@arctester.test", passwordHash: "test-only", role: "ADMIN" } });
    bearer = "arc_admin_" + randomBytes(32).toString("base64url");
    await server.db.adminMcpKey.create({ data: {
      userId: admin.id, name: "lesson-authoring-test", keyHash: digest(bearer),
      scopes: ["lessons:read", "lessons:write", "lessons:publish", "animations:write"],
    } });
  });
  afterAll(async () => { await server.close(); });

  it("creates, reads, validates and edits lesson JSON and declarative animation actions", async () => {
    const listed = await fetch(server.baseUrl + "/mcp/admin", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + bearer },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    }).then(response => response.json()) as { result?: { tools?: Array<{ name: string }> } };
    expect(listed.result?.tools?.map(tool => tool.name)).toEqual(expect.arrayContaining([
      "list_lesson_drafts", "get_lesson_draft", "create_lesson_draft", "update_lesson_draft",
      "add_lesson_animation_action", "add_lesson_animation_actions", "replace_lesson_scene_timeline",
      "duplicate_lesson_scene", "get_lesson_scene_templates", "apply_lesson_scene_template", "set_lesson_animation_track", "validate_lesson_draft", "add_lesson_scene",
      "update_lesson_scene", "reorder_lesson_scenes", "analyze_lesson_quality", "get_lesson_authoring_guide", "publish_lesson_draft",
    ]));

    const validation = await callTool("validate_lesson_draft", { script, storyboard });
    expect(validation).toMatchObject({ valid: true, title: script.title, sceneCount: 3, timelineActionCount: 0 });

    const guide = await callTool("get_lesson_authoring_guide", {});
    expect(guide.workflow).toEqual(expect.arrayContaining(["Read syllabus/source material and record exact grounding notes.", "Run validate_lesson_draft, then analyze_lesson_quality, fix warnings and request human subject-matter review."]));

    const quality = await callTool("analyze_lesson_quality", { script, storyboard });
    expect(quality).toMatchObject({ valid: true, metrics: { sceneCount: 3, interactiveCheckpointCount: 0, groundingNoteCount: 1 } });
    expect(quality.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: "static_diagram" }), expect.objectContaining({ code: "no_interactive_checkpoint" })]));

    const created = await callTool("create_lesson_draft", {
      title: script.title, subject: "Computer Science", topic: "Stacks", script, storyboard,
    });
    expect(created).toMatchObject({ reviewRequired: true, draft: { title: script.title, status: "DRAFT" } });
    const lessonId = created.draft.id as string;

    const read = await callTool("get_lesson_draft", { lessonId });
    expect(read.draft).toMatchObject({ id: lessonId, script, storyboard, status: "DRAFT" });
    const initialUpdatedAt = read.draft.updatedAt as string;

    const animation = await callTool("add_lesson_animation_action", {
      lessonId, expectedUpdatedAt: initialUpdatedAt, sceneIndex: 1,
      action: { atMs: 500, action: "move_item", targetIndex: 1, x: 120, y: -20, durationMs: 900 },
    });
    expect(animation).toMatchObject({ lessonId, sceneIndex: 1, timelineActionCount: 1, action: { action: "move_item", targetIndex: 1, x: 120, y: -20 } });

    const batch = await callTool("add_lesson_animation_actions", {
      lessonId, expectedUpdatedAt: animation.updatedAt, sceneIndex: 1,
      actions: [
        { atMs: 1800, action: "highlight_item", targetIndex: 1, durationMs: 650, easing: "ease_out" },
        { atMs: 3000, action: "fade_item", targetIndex: 1, opacity: 0.35, durationMs: 500 },
      ],
    });
    expect(batch).toMatchObject({ lessonId, sceneIndex: 1, addedActionCount: 2, timelineActionCount: 3 });

    const afterAnimation = await callTool("get_lesson_draft", { lessonId });
    const insertedScene = {
      sceneType: "text_reveal", title: "Why LIFO matters",
      narration: "The newest item is at the top, so it is the first item removed.",
      onScreenText: "Last in, first out", durationMs: 3500, visual: {}, timeline: [],
    };
    const inserted = await callTool("add_lesson_scene", {
      lessonId, expectedUpdatedAt: afterAnimation.draft.updatedAt, position: 1, scene: insertedScene,
    });
    expect(inserted).toMatchObject({ lessonId, insertedAt: 1, sceneCount: 4 });
    const afterInsert = await callTool("get_lesson_draft", { lessonId });
    const reordered = await callTool("reorder_lesson_scenes", {
      lessonId, expectedUpdatedAt: afterInsert.draft.updatedAt, sceneOrder: [0, 2, 1, 3],
    });
    expect(reordered).toMatchObject({ lessonId, sceneOrder: [0, 2, 1, 3], sceneCount: 4 });
    const afterReorder = await callTool("get_lesson_draft", { lessonId });
    const revisedDiagram = {
      ...afterReorder.draft.storyboard.scenes[1],
      title: "Stack contents revised",
    };
    const sceneUpdate = await callTool("update_lesson_scene", {
      lessonId, expectedUpdatedAt: afterReorder.draft.updatedAt, sceneIndex: 1, scene: revisedDiagram,
    });
    expect(sceneUpdate).toMatchObject({ lessonId, sceneIndex: 1, sceneCount: 4 });
    const afterSceneUpdate = await callTool("get_lesson_draft", { lessonId });
    expect(afterSceneUpdate.draft.storyboard.scenes[1].title).toBe("Stack contents revised");
    await expect(callTool("reorder_lesson_scenes", {
      lessonId, expectedUpdatedAt: afterSceneUpdate.draft.updatedAt, sceneOrder: [0, 0, 2, 3],
    })).rejects.toThrow(/complete permutation/i);

    expect(afterAnimation.draft.storyboard.scenes[1].timeline).toHaveLength(3);
    expect(afterAnimation.draft.storyboard.scenes[1].timeline[0]).toMatchObject({ action: "move_item", x: 120, y: -20 });

    await expect(callTool("add_lesson_animation_action", {
      lessonId, expectedUpdatedAt: initialUpdatedAt, sceneIndex: 1,
      action: { atMs: 1500, action: "scale_item", targetIndex: 1, scale: 1.4 },
    })).rejects.toThrow(/changed since it was read/i);

    const duplicated = await callTool("duplicate_lesson_scene", {
      lessonId, expectedUpdatedAt: afterSceneUpdate.draft.updatedAt, sceneIndex: 1, insertAt: 2,
    });
    expect(duplicated).toMatchObject({ lessonId, duplicatedSceneIndex: 1, insertedAt: 2, sceneCount: 5 });
    const afterDuplicate = await callTool("get_lesson_draft", { lessonId });
    expect(afterDuplicate.draft.storyboard.scenes[1].title).toBe(afterDuplicate.draft.storyboard.scenes[2].title);
    const replacementTimeline = [{ atMs: 900, action: "highlight_item", targetIndex: 0, durationMs: 500, easing: "ease_in_out" }];
    const replacedTimeline = await callTool("replace_lesson_scene_timeline", {
      lessonId, expectedUpdatedAt: afterDuplicate.draft.updatedAt, sceneIndex: 2, timeline: replacementTimeline,
    });
    expect(replacedTimeline).toMatchObject({ lessonId, sceneIndex: 2, timelineActionCount: 1 });
    const afterTimelineReplace = await callTool("get_lesson_draft", { lessonId });
    expect(afterTimelineReplace.draft.storyboard.scenes[2].timeline).toEqual(expect.arrayContaining([expect.objectContaining({ action: "highlight_item", atMs: 900 })]));

    const templates = await callTool("get_lesson_scene_templates", {});
    expect(templates.templates.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining(["progressive_diagram", "step_by_step", "worked_equation", "interactive_checkpoint", "concept_reveal"]));
    for (const template of templates.templates as Array<{ id: string; sceneType: string; example: Record<string, unknown> }>) { const parsed = LessonSceneSchema.safeParse({ sceneType: template.sceneType, ...template.example }); expect(parsed.success, template.id + ": " + (parsed.success ? "" : JSON.stringify(parsed.error.issues))).toBe(true); }
    const applied = await callTool("apply_lesson_scene_template", {
      lessonId, expectedUpdatedAt: afterTimelineReplace.draft.updatedAt,
      templateId: "progressive_diagram", overrides: {
        title: "Queue front and rear",
        narration: "The front points to the next item to remove while the rear marks where a new item is inserted.",
        onScreenText: "Front → dequeue · Rear → enqueue",
        visual: { label: "Queue", items: ["Front", "A", "B", "Rear"], connections: [] },
      },
    });
    expect(applied).toMatchObject({ lessonId, templateId: "progressive_diagram", insertedAt: 4, sceneCount: 6, scene: { sceneType: "diagram", title: "Queue front and rear" } });
    const afterTemplate = await callTool("get_lesson_draft", { lessonId });
    expect(afterTemplate.draft.storyboard.scenes[4].title).toBe("Queue front and rear");
    const xTrack = await callTool("set_lesson_animation_track", {
      lessonId, expectedUpdatedAt: afterTemplate.draft.updatedAt, sceneIndex: 4, targetIndex: 1, property: "x",
      keyframes: [{ atMs: 700, value: 30, durationMs: 500, easing: "ease_in" }, { atMs: 1800, value: 90, durationMs: 700, easing: "ease_out" }],
    });
    expect(xTrack).toMatchObject({ lessonId, sceneIndex: 4, targetIndex: 1, property: "x", keyframeCount: 2 });
    const yTrack = await callTool("set_lesson_animation_track", {
      lessonId, expectedUpdatedAt: xTrack.updatedAt, sceneIndex: 4, targetIndex: 1, property: "y",
      keyframes: [{ atMs: 1000, value: -15 }, { atMs: 2400, value: 25 }],
    });
    expect(yTrack).toMatchObject({ property: "y", keyframeCount: 2 });
    const afterTracks = await callTool("get_lesson_draft", { lessonId });
    const trackActions = afterTracks.draft.storyboard.scenes[4].timeline.filter((action: { action: string; targetIndex?: number }) => action.targetIndex === 1 && action.action === "move_item");
    expect(trackActions).toEqual([
      expect.objectContaining({ atMs: 700, x: 30 }),
      expect.objectContaining({ atMs: 1000, y: -15 }),
      expect.objectContaining({ atMs: 1800, x: 90 }),
      expect.objectContaining({ atMs: 2400, y: 25 }),
    ]);
    await expect(callTool("set_lesson_animation_track", {
      lessonId, expectedUpdatedAt: xTrack.updatedAt, sceneIndex: 4, targetIndex: 1, property: "scale",
      keyframes: [{ atMs: 500, value: 1.2 }],
    })).rejects.toThrow(/changed since it was read/i);
    await expect(callTool("set_lesson_animation_track", {
      lessonId, expectedUpdatedAt: afterTracks.draft.updatedAt, sceneIndex: 4, targetIndex: 1, property: "scale",
      keyframes: [{ atMs: 1000, value: 9 }],
    })).rejects.toThrow();

    const updatedScript = { ...script, keyTakeaways: ["Stack follows LIFO order", "Only the top item can be pushed or popped"] };
    const updated = await callTool("update_lesson_draft", {
      lessonId, expectedUpdatedAt: afterTracks.draft.updatedAt,
      title: script.title, script: updatedScript, storyboard: afterTracks.draft.storyboard,
    });
    expect(updated.draft).toMatchObject({ id: lessonId, title: script.title, status: "DRAFT" });

    const drafts = await callTool("list_lesson_drafts", { status: "DRAFT", subject: "Computer Science" });
    expect(drafts.drafts).toEqual(expect.arrayContaining([expect.objectContaining({ id: lessonId, title: script.title })]));

    const reviewSnapshot = await callTool("get_lesson_draft", { lessonId });
    const reviewedUpdatedAt = reviewSnapshot.draft.updatedAt as string;
    await expect(callTool("publish_lesson_draft", {
      lessonId, expectedUpdatedAt: reviewedUpdatedAt, confirm: false,
    })).rejects.toThrow();
    await expect(callTool("publish_lesson_draft", {
      lessonId, expectedUpdatedAt: new Date(Date.parse(reviewedUpdatedAt) - 1000).toISOString(), confirm: true,
    })).rejects.toThrow(/changed after review/i);
    const published = await callTool("publish_lesson_draft", {
      lessonId, expectedUpdatedAt: reviewedUpdatedAt, confirm: true,
    });
    expect(published).toMatchObject({
      draft: { id: lessonId, title: script.title, status: "PUBLISHED" },
      humanConfirmationRequired: true,
    });

    const publishAudit = await server.db.adminMcpAuditLog.findFirst({
      where: { tool: "publish_lesson_draft", success: true, actorId: Number((await server.db.adminMcpKey.findUnique({ where: { keyHash: digest(bearer) }, select: { userId: true } }))?.userId) },
      orderBy: { createdAt: "desc" },
    });
    expect(publishAudit).toMatchObject({
      tool: "publish_lesson_draft",
      success: true,
      summary: "published human-reviewed lesson draft " + lessonId,
    });
    await expect(callTool("update_lesson_draft", {
      lessonId, expectedUpdatedAt: reviewedUpdatedAt,
      title: script.title, script: updatedScript, storyboard: afterAnimation.draft.storyboard,
    })).rejects.toThrow(/immutable/i);
    await server.db.lessonDraft.delete({ where: { id: lessonId } });
  });

  it("denies lesson publishing when the MCP key lacks lessons:publish", async () => {
    const admin = await server.db.user.create({
      data: { email: "admin-mcp-no-publish@arctester.test", passwordHash: "test-only", role: "ADMIN" },
    });
    const restrictedBearer = "arc_admin_" + randomBytes(32).toString("base64url");
    await server.db.adminMcpKey.create({
      data: {
        userId: admin.id,
        name: "lesson-authoring-without-publish",
        keyHash: digest(restrictedBearer),
        scopes: ["lessons:read", "lessons:write"],
      },
    });

    const response = await fetch(server.baseUrl + "/mcp/admin", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + restrictedBearer },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "publish_lesson_draft",
          arguments: {
            lessonId: "not-a-real-draft",
            expectedUpdatedAt: new Date().toISOString(),
            confirm: true,
          },
        },
      }),
    });
    const body = await response.json() as { error?: { code?: number; message?: string }; result?: unknown };

    expect(response.status).toBe(200);
    expect(body.error).toMatchObject({
      code: -32003,
      message: "Missing lessons:publish scope.",
    });
    expect(body.result).toBeUndefined();

    const deniedAudit = await server.db.adminMcpAuditLog.findFirst({
      where: { tool: "publish_lesson_draft", actorId: admin.id },
      orderBy: { createdAt: "desc" },
    });
    expect(deniedAudit).toMatchObject({
      actorId: admin.id,
      tool: "publish_lesson_draft",
      success: false,
      summary: "",
    });
  });
});
