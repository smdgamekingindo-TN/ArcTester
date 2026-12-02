# Google Antigravity — ArcTester Lesson Authoring

This guide describes how to use Google Antigravity as an authoring agent through ArcTester's existing remote administrator MCP endpoint.

## Connection

- MCP endpoint: `https://arctester.onrender.com/mcp/admin`
- Transport: remote HTTP MCP using the server's supported JSON-RPC tool protocol.
- Authentication: use an administrator MCP OAuth connection where available, or a dedicated administrator MCP bearer key created in ArcTester.
- Minimum scopes: `lessons:read`, `lessons:write`, and `animations:write`.
- Keep the credential in Antigravity's secret/credential store. Never paste it into lesson content, source files, Git commits, screenshots or prompts.
- Use a dedicated key for Antigravity and revoke it from ArcTester when no longer needed. Do not reuse a personal production credential across agents.

The MCP service enforces administrator authorization, per-tool scopes, audit logging, draft-only editing and optimistic concurrency. Published lesson drafts are immutable.

## Available lesson tools

| Tool | Purpose |
| --- | --- |
| `get_lesson_authoring_guide` | Read the canonical lesson structure, animation rules, accessibility requirements and review workflow. |
| `list_lesson_drafts` | Find drafts by status and subject. |
| `get_lesson_draft` | Read the complete script and storyboard plus the current `updatedAt` token. |
| `create_lesson_draft` | Create a new DRAFT from validated script and storyboard JSON. |
| `update_lesson_draft` | Replace script/storyboard content with optimistic concurrency protection. |
| `add_lesson_scene` | Insert a complete scene at a specific position. |
| `update_lesson_scene` | Replace one scene without rewriting the other scenes. |
| `reorder_lesson_scenes` | Reorder scenes using a complete permutation of current zero-based indexes. |
| `add_lesson_animation_action` | Append one validated timeline action to a scene. |\n| `add_lesson_animation_actions` | Append up to 48 timeline actions atomically in one request. |
| `set_lesson_animation_track` | Create or replace a property-specific keyframe track for a diagram item while preserving other property tracks. |\n| `replace_lesson_scene_timeline` | Replace or retime a scene’s entire animation timeline. |\n| `duplicate_lesson_scene` | Duplicate a scene to reuse a visual pattern. |\n| `get_lesson_scene_templates` | Fetch validated starting patterns for diagrams, steps, equations, checkpoints and concept reveals. |
| `apply_lesson_scene_template` | Instantiate a validated template, customize its scene fields and insert it before the final checkpoint by default. |
| `validate_lesson_draft` | Check schema and structural constraints without saving. |
| `analyze_lesson_quality` | Run deterministic heuristic QA and return actionable warnings. |

## Recommended Antigravity workflow

1. Call `get_lesson_authoring_guide` before generating content.
2. Read the syllabus and source material supplied by the lesson owner. Record exact source references in `groundingNotes`; never invent citations.
3. Create a script with 2–8 measurable learning objectives, 2–12 teaching sections, concrete examples and key takeaways.
4. Create a storyboard with 3–24 scenes. Use a progression such as motivation → concept → visual explanation → worked example → checkpoint. The final scene must be a checkpoint and at least one scene must be a diagram or step sequence.
5. Use `create_lesson_draft` to save the first version as DRAFT.
6. Call `get_lesson_draft` before every edit. Pass its exact `updatedAt` value to every mutation. If a concurrency conflict occurs, fetch again and reconcile; never retry with a stale timestamp.
7. Use `get_lesson_scene_templates` to inspect reusable patterns, then `apply_lesson_scene_template` to insert a customized scene. The tool defaults to inserting before the final checkpoint and validates the entire storyboard. Use scene-level tools for focused edits. Use `set_lesson_animation_track` to author x/y position, scale, rotation and opacity keyframes for a diagram item; use timeline actions to reveal, highlight or emphasize content. Keep all lesson content declarative; do not generate JavaScript, HTML, shell commands or executable expressions.
7a. For a `trace` checkpoint, author a structured `traceControl` with ordered `variables`, matching `initialState` values, and matching `expectedState` values. Use 1–8 unique variable names; each state array must contain exactly one string value per variable. The web and mobile lesson players render one text input per variable, initialize from `initialState`, and grade submitted values in authored variable order. If `traceControl` is absent, the legacy option-based trace checkpoint remains playable. Checkpoint answer keys remain client-visible practice feedback, not secure exam scoring.
8. Run `validate_lesson_draft`, then `analyze_lesson_quality`. Fix warnings and repeat both checks.
9. Request human review. AI-created material stays DRAFT; these tools do not approve or publish lessons.

## Suggested Antigravity task prompt

> Build an ArcTester lesson for the supplied syllabus topic and source material. First call get_lesson_authoring_guide. Produce a concise, accurate, engaging lesson with measurable objectives, worked examples, progressive diagrams or step animations, and interactive checkpoints with explanations and hints. Keep terminology consistent, use natural narration, and cite only sources actually supplied. Create or update a DRAFT through the lesson MCP tools. Validate it and run the quality audit. Fix every warning you can resolve from the supplied evidence. Do not approve or publish. Return the draft ID, source coverage, scene outline, validation result and remaining human-review questions.

## Quality and safety boundaries

- The quality score is a deterministic heuristic, not a factuality score. It cannot verify syllabus alignment or prove that an explanation is correct.
- Human subject-matter review is required for factual accuracy, source quality, calculations, code traces, language and answer keys.
- Checkpoint answer keys are client-visible in lesson packages. They are for practice feedback, not secure graded exams or certificate decisions.
- Use original or properly licensed assets. Never invent license/source metadata.
- Published versions remain immutable. Make a new draft/version for changes.
- No production LLM/TTS inference is performed by these authoring tools. Antigravity generates the supplied draft content; ArcTester validates and stores it.
