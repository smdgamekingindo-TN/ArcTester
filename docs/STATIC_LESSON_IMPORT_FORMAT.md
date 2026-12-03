# Static lesson package format

ArcTester can import a prepared lesson as an unpublished draft from the admin Lesson Studio. This path **does not call the lesson-writing model**. The API validates the script and storyboard using the same schemas as generated lessons, then saves them in PostgreSQL.

## File

Use a UTF-8 JSON file, up to 256 KB, with this shape:

```json
{
  "title": "Stack operations",
  "subject": "Computer Science",
  "topic": "Stacks",
  "script": {
    "title": "Stack operations",
    "learningObjectives": ["Explain last in, first out order", "Trace push and pop operations"],
    "sections": [
      { "heading": "What is a stack?", "explanation": "A stack is a linear data structure that follows last in, first out order.", "example": "A stack of plates: the last plate placed on top is the first one removed.", "teacherCue": "" },
      { "heading": "Push and pop", "explanation": "Push adds an element to the top of the stack. Pop removes the element currently at the top.", "example": "Push A, then push B. A pop removes B first.", "teacherCue": "" }
    ],
    "keyTakeaways": ["A stack follows LIFO order", "Push adds and pop removes at the top"],
    "groundingNotes": []
  },
  "storyboard": {
    "scenes": [
      { "sceneType": "title_card", "title": "Stacks", "narration": "Learn how a stack stores and removes values.", "onScreenText": "Stack · LIFO", "durationMs": 3000, "visual": {} },
      { "sceneType": "step_sequence", "title": "Push and pop", "narration": "Push adds to the top. Pop removes from the top.", "onScreenText": "Last in, first out", "durationMs": 6000, "visual": { "steps": ["Push A", "Push B", "Pop B"] } },
      {
        "sceneType": "checkpoint", "title": "Quick recall",
        "narration": "Answer this question to check your understanding.",
        "onScreenText": "Which value pops first?", "durationMs": 5000, "visual": {},
        "interaction": {
          "type": "single_choice",
          "prompt": "If A is pushed and then B is pushed, which value is popped first?",
          "options": ["A", "B", "Both together"],
          "correctOptionIndices": [1],
          "explanation": "A stack follows last in, first out order, so B is removed first.",
          "hint": "Think about the most recently pushed value.",
          "allowRetry": true,
          "maxAttempts": 3
        }
      }
    ]
  }
}
```

## Exporting a draft

Open any saved draft in Lesson Studio and choose **Export lesson package**. ArcTester downloads a UTF-8 JSON file using the same schema accepted by the import control above. The exported file includes the teaching script, storyboard, and college/branch audience metadata, so it can be reviewed or imported as a separate unpublished draft.

Student-account targeting is intentionally not exported: drafts targeted to selected students export with the default `ALL` audience and an empty student ID list. This prevents private account identifiers from being copied into a portable file. Re-select the intended students after importing if the new draft should be restricted.

This source-package export contains authoring JSON only. It does not bundle uploaded narration binaries or immutable published-version objects; those remain in their private storage locations.

## Exporting a published immutable version

In Lesson Studio's **Published version history**, choose **Export complete version** on a READY version. The admin API verifies the stored manifest against its database checksum and verifies every scene/media object against the manifest before returning a portable JSON backup. Binary object bytes are Base64-encoded in the backup, preserving each object's key, MIME type, byte length and SHA-256 checksum.

The endpoint limits the combined unencoded scene/media payload to 25 MB to avoid unbounded memory use. Larger packages must be backed up through the configured storage provider. This immutable-version backup is a distinct format from the editable source JSON above; importing immutable backups into a new lesson version is a separate workflow and is not yet supported.

## Animation timeline

A scene may include `timeline`; older packages without it remain valid and render all visual content immediately. The timeline is declarative data only—never JavaScript, HTML, or executable expressions.

```json
"timeline": [
  { "atMs": 500, "action": "reveal_step", "targetIndex": 0, "durationMs": 450 },
  { "atMs": 1800, "action": "reveal_step", "targetIndex": 1, "durationMs": 450 },
  { "atMs": 3200, "action": "highlight_item", "targetIndex": 0, "durationMs": 900 },
  { "atMs": 4800, "action": "emphasize_text", "durationMs": 700 }
]
```

- `atMs` is the cue time from the start of the scene, in milliseconds. When narration audio is playing, the player follows the audio clock; otherwise, the scene animation clock drives the cues.
- `reveal_item` and `highlight_item` target a zero-based index in `visual.items`.
- `reveal_step` targets a zero-based index in `visual.steps`.
- `emphasize_text` emphasizes the scene's on-screen text and must not include `targetIndex`.
- `move_item` targets a diagram item and animates `x`/`y` offsets in logical pixels (−500 to 500); provide at least one.
- `scale_item` targets a diagram item and animates `scale` (0.1 to 4; 1 is original size).
- `rotate_item` targets a diagram item and animates `rotationDeg` (−360 to 360).
- `fade_item` targets a diagram item and animates `opacity` (0 to 1).
- `morph_item` targets a diagram item and smoothly morphs its corner geometry to `shape`: `square`, `rounded`, or `pill`. The player interpolates the corner radius from the scene clock; later morph cues start from the previous target shape.
- Item motion and shape-morph actions are valid only in `diagram` scenes. Values are absolute targets relative to the item's base layout; the player interpolates them deterministically from cue start to end.
- A morph cue must include exactly one supported `shape` value. Other action types must not include `shape`.
- `durationMs` controls transient highlight/emphasis time; it defaults to 600 ms and must be 100–10000 ms.
- `easing` supports `linear`, `ease_in`, `ease_out`, and `ease_in_out`.
- A timeline may contain at most 48 actions. Every cue must start before `durationMs` for the scene.
- If reduced motion is enabled, all items and steps remain visible and transient motion/highlights are suppressed.

## Checkpoint interactions

Interactions are optional and valid only on `checkpoint` scenes. Supported types are `single_choice`, `multiple_choice`, `true_false`, `ordering`, and `predict_next_state`. Each interaction defines a prompt, 2–8 options, correct option indexes, an explanation, an optional hint, and retry settings. For ordering tasks, `correctOptionIndices` is the complete expected sequence; for other types it is a set of correct indexes.

**Important:** these are learning checkpoints, not secure assessments. The answer key is included in the client lesson package so a learner can inspect it. Do not use this client-side interaction contract for graded exams, certificates, or any high-stakes scoring; those must be evaluated by the server.

## Validation rules

- `title`, `subject`, and `topic` are required; the package title must exactly match `script.title`.
- Script: 2–8 objectives, 2–12 sections, 2–10 takeaways.
- Storyboard: 3–24 scenes, at least one diagram or step sequence, and a final checkpoint.
- Diagram connections must reference visible diagram items; equation scenes need an equation; step sequences need at least two steps.
- Total scene duration cannot exceed eight minutes.
- Import creates a **DRAFT** only. Admin must review, save if needed, and explicitly publish it.
- Never include executable markup, scripts, external URLs, or private student data in lesson content.

The file is imported into the database. Do not rely on Render's local filesystem for persistent uploaded lessons.


## Lesson Studio scene authoring

After importing a package, the visual storyboard editor supports adding a new diagram scene, duplicating an existing scene, moving scenes earlier or later, and deleting scenes from an unpublished draft. Scene operations preserve independent nested timeline/visual data when duplicating.

The editor enforces the package's 3–24 scene range, keeps the final checkpoint pinned, and prevents deleting the only diagram or step-sequence scene. Save the draft to run the authoritative API schema validation before publishing. These controls edit the same storyboard JSON used by import, MCP authoring, and the student playback package; they do not create a second lesson format.


## Immutable published-version backups

The admin **Export complete version** action creates an `arctester-immutable-lesson-v1` backup containing the verified manifest, every scene/media object as base64, and private checkpoint answer-key rows. Treat this file as sensitive: checkpoint answers are included for lossless administrator recovery and must never be shared with students.

Use **Import complete version** in the same lesson's version history to restore it. Import verifies the manifest, exact object set, canonical base64, byte lengths, MIME types and SHA-256 digests before uploading anything. It writes objects under a newly generated immutable version ID, recreates version assets and private checkpoint keys, then atomically switches the active version. It never overwrites an existing version or carries student progress/attempt history into the imported version.

Imports are limited to 25 MB of decoded scene/media bytes and must target the lesson that originally produced the backup. The imported backup creates the next version number; it does not restore the old version ID or version number.


## Shared authoring validation
The Lesson Studio API and Admin MCP `validate_lesson_draft` tool use the same server-side authoring validation service. MCP can validate a saved draft by `lessonId` or validate a supplied script/storyboard pair. Validation is read-only; it does not approve, save or publish the lesson.
