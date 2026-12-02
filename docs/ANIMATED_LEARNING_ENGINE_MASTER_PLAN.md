# ArcTester Animated Learning Engine — Master Plan

**Status:** Deterministic timeline playback, diagram motion primitives including shape morph and camera pan/zoom, private versioned package delivery, package-first web/mobile playback, visual scene/timeline authoring, timed captions, local waveform preview, and per-scene narration upload are implemented. Cross-scene seeking with checkpoint guards is implemented in web and mobile. Mobile offline lesson-content persistence, account-scoped narration downloads, SHA-256 verification, and local narration playback are implemented. Remaining work includes real-device audio-clock drift verification, path drawing/richer transitions, a searchable asset registry, expanded interaction types, and the complete Admin MCP workflow. This remains foundational authoring, not a complete production studio.
**Target:** AP ECET CSE first; reusable across subjects  
**Production decision:** No LLM or TTS inference in ArcTester production. Lesson authoring and media generation run locally on the creator workstation. Reviewed static lesson packages are published to Google Drive and loaded by ArcTester.

> This is a plan, not a claim that the engine or listed features already exist. Validate decisions through a vertical-slice prototype and measurements.

## 1. Vision

Build a reusable, data-driven educational runtime combining:
- YouTube-style animated visual explanations.
- Duolingo-style active learning, checkpoints, immediate feedback and progression.
- Natural Telugu-English narration with technical vocabulary preserved.
- Static, versioned content generated once and reviewed before publication.
- Mobile-first playback for budget Android devices and unstable networks.
- A local lesson-production studio that generates, edits, validates, packages and publishes content.

The learner should understand, predict, practice, correct mistakes and recall. Animation quality alone is not the success metric.

## 2. Constraints and non-goals

- No production LLM, TTS, image-generation or video-generation inference service.
- No student-time AI generation; lesson playback is static and deterministic.
- No lesson media binaries in PostgreSQL.
- No bespoke player implementation per topic.
- No mandatory Rust/WASM in the first prototype.
- No unreviewed AI-generated explanations, assets or questions served to students.
- Avoid large prerecorded videos where interactive scene data and reusable visuals work better.
- Do not add another backend/database without a measured need.

## 3. Architecture

### Local authoring workstation
Local model tools (optional), local TTS, image/diagram preparation, scene composition, audio alignment, preview, QA, package build and Google Drive publishing. Local tools should be interchangeable and usable offline where practical.

### Production
- Existing React + TypeScript web app: lesson player.
- Existing Expo/React Native app: mobile player using the shared lesson schema and platform-specific renderer adapters.
- Existing Express API + PostgreSQL: catalog, access, publication metadata, progress and analytics.
- Google Drive: versioned manifests, scene files, audio, images, animation files and optional downloadable packages.
- Vercel: frontend hosting; Render: API/database hosting.
- CDN caching and immutable versioned object keys.

### Content flow
Syllabus/source material → local lesson draft → human review → scene plan → asset resolution → local TTS/audio processing → timeline alignment → automated validation → device preview → immutable Google Drive publish → catalog pointer update → student playback → progress events.

### Runtime modules
1. Lesson Catalog
2. Lesson Player
3. Scene Runtime
4. Animation Renderer
5. Audio Runtime
6. Interaction Runtime
7. Asset Resolver and Cache
8. Progress/Mastery Adapter
9. Diagnostics and performance telemetry

## 4. Technology decisions

| Layer | Initial choice | Boundary / future |
|---|---|---|
| Player UI | React + TypeScript | Keep orchestration in TS |
| Mobile | Expo / React Native + TS | Shared schema, native adapters |
| Technical diagrams | SVG + CSS | Canvas only for measured dense scenes |
| Character motion | Rive, after license/runtime spike | Lottie for simple decorative sequences |
| Timeline | Deterministic TypeScript | Rust/WASM only for profiled expensive computations |
| Lesson generation | Local tools on creator laptop | Optional local CLI adapters |
| TTS | Local model/tool on creator laptop | Multiple engines behind one adapter |
| API | Existing Express | No inference microservice |
| Metadata | Existing PostgreSQL/Prisma | Add models only after schema review |
| Media | Google Drive | Immutable versioned files; authenticated API proxy; no CDN guarantee |
| Package | JSON manifest + media | Optional offline ZIP |



### Google Drive storage constraints
The selected storage account has approximately 15 GB available. Drive storage is shared with Gmail and Google Photos and is subject to Drive API quotas, download limits and account storage. Treat it as a low-volume static package store, not a CDN. Keep files private and proxy student reads through the authenticated API; persist Drive file IDs, never public sharing links. Use server-side OAuth with a dedicated app-managed folder and a narrowly scoped Drive API permission. If delivery volume or quota becomes a bottleneck, replace the provider adapter later without changing lesson package schemas.

### Rust decision
Rust is an optional performance and simulation module, not the main renderer. Potential use: graph/tree layout, algorithm tracing, geometry, large deterministic simulations or timeline calculations if profiling proves expensive. First implement and benchmark a TypeScript version. Keep a narrow, versioned WASM interface and a TypeScript fallback. Rust will not automatically accelerate browser SVG/CSS rendering.

## 5. Versioned lesson package

Package contents:
- manifest: lesson identity, schema version, objectives, topic, locale, duration, scene list, asset references and publication version
- scenes: narration, visual composition, actions, checkpoints, transitions and accessibility text
- audio: scene-level narration and optional effects
- captions: timed Telugu, English or mixed-language segments
- assets: images, SVG, Rive/Lottie or reusable asset IDs
- validation report: warnings, checksums and QA status
- authoring source notes: source citations, reviewer notes and evidence; private notes never exposed to students

### Versioning rules
- Published versions are immutable. Matching narration audio is copied into the version-scoped package only when its narration fingerprint matches the current scene; stale audio is omitted. Voice/model provenance and checksums are recorded in the manifest and asset metadata.
- Changed narration regenerates only that scene's audio and alignment.
- Changed visuals do not regenerate audio unless timing/narration changes.
- Assets have stable IDs, version/hash and license/source metadata.
- Catalog points to an explicit published version.
- Rollback changes the catalog pointer; never overwrite old published objects.
- Schema upgrades are explicit and validated.

### Scene contract
Each scene defines scene ID/type, duration, narration/audio, caption segments, visual elements with stable IDs, timed actions, focus/camera target, interactions, transition policy, alt text and reduced-motion alternative.

Scene data describes what should happen; the renderer decides how. Lesson packages must not contain arbitrary executable JavaScript or eval-like scripts.

## 6. Animation engine

### Core primitives
Appear/disappear, move, scale, rotate, compatible shape transform, highlight/focus/dim, draw path/arrow, reveal text/formula, reorder/stack/split/merge, safe camera pan/zoom, wait/cue/transition.

**Implemented timeline action set:** `reveal_item`, `highlight_item`, `reveal_step`, `emphasize_text`, plus the current slice's `move_item`, `scale_item`, `rotate_item`, and `fade_item`. Diagram motion actions are target-indexed and declarative, interpolate from the scene clock, support deterministic seek, and resolve to final positions under reduced-motion mode. Additional primitives remain planned; do not claim shape morphing, camera control, path drawing, or drag/drop until they are implemented and tested.

Each action defines start/end state, duration, easing, cancellation, reduced-motion behavior and deterministic seeking.

### Scene templates
- story intro
- concept explanation
- diagram walkthrough
- data structure operation
- algorithm trace
- equation derivation
- step sequence
- comparison
- simulation
- interactive checkpoint
- worked example
- recap
- celebration

Templates reuse one runtime; they are not separate players.

### Synchronization
- Audio is the narration timing authority.
- Use local forced alignment/audio analysis where available; LLM timestamps are estimates, not final.
- Timeline editor supports phrase/word cues and manual adjustment.
- Pause/resume/seek must keep audio and visual clock consistent.
- Handle buffering, background/foreground, audio focus and interruptions.
- Do not animate every word; highlight only meaningful concepts.

### Motion design
Shared easing/duration/spacing/color/type tokens; consistent mascot/character set; educational focus; limited simultaneous motion; readable labels; no flashing or distracting loops. Mobile player now supports pause/resume, narration replay, captions on/off, and narration speed cycling (0.75×, 1×, 1.25×, 1.5×); reduced-motion mode remains available. Mobile player now includes scene-local 10-second rewind/forward seeking; progress scrubber and cross-scene seeking remain planned controls.

## 7. Visual asset pipeline

### Asset classes
Original SVG diagrams; reusable technical objects (stack nodes, queue elements, tree nodes, graph edges, memory cells, CPU blocks, number tiles); mascot rigs; backgrounds; icons; reviewed AI-generated analogy art; licensed optional sound effects.

### Asset registry fields
Asset ID/type/name/description; topic tags/search terms; source/creator/license/attribution/acquisition date; content hash/format/dimensions/duration/size; compatible renderer and actions; locale/alt text; version/review/deprecation state; Google Drive file ID.

### Asset selection
Scene planner searches the registry by concept, tags and supported actions. Prefer reuse. If no suitable asset exists, create an explicit asset request for admin review. Never fabricate license data. Use generated imagery for illustrative stories, not exact technical diagrams. Precise diagrams should be structured SVG/scene elements and verified.

## 8. Voice and Telugu-English localization

### Production steps
1. Write an accurate explanation from syllabus/source.
2. Review code-switching and technical terminology.
3. Split narration into scene-sized chunks.
4. Generate voice locally.
5. Normalize loudness, check clipping and trim silence carefully.
6. Align narration and captions.
7. Preview with animation and human-review.
8. Publish immutable audio assets.

### Language profile
Initial profile: te-en, conversational Telugu as primary language, retaining common English technical terms. English profile can be added immediately; other Indian languages later.

Profile controls script/transliteration policy, glossary, number/formula reading, pronunciation overrides, punctuation/pauses, caption behavior and voice metadata.

### Quality rules
- Natural conversational Telugu, not literal textbook translation.
- Preserve standard terms such as Stack, Queue, Push, Pop, Array, Algorithm, Memory and Time Complexity where natural.
- Separate narration from visible technical labels.
- Support Telugu script mixed with Latin technical words.
- Validate abbreviations, formulas, numbers and code identifiers.
- Keep one consistent narrator for prototype.
- Maintain human-reviewed pronunciation glossary.
- Provide transcript, captions and replay.

### Audio storage
Audio in Google Drive, never PostgreSQL. Prefer scene-level MP3 initially for broad compatibility; evaluate Opus only after device tests. Store duration, codec, sample rate, loudness, narration hash, voice/model/version and locale in metadata. Generate locally; production serves finalized private files through the authenticated API. Use a logical immutable package path such as lessons/{lessonId}/{version}/audio/{sceneId}-{hash}.mp3 and map it to a Drive file ID.

## 9. Local Lesson Studio

Start as local CLI + browser preview, then evolve to a richer editor.

Features:
- lesson outline/objective editor
- scene list and templates
- narration editor with glossary hints
- asset search, preview and replacement
- timeline and waveform preview, with per-scene narration upload bound to the saved narration hash
- visual event inspector
- preview play/pause/seek/speed
- checkpoint/question editor
- caption alignment editor
- validation/source/license checklist
- mobile/tablet/desktop viewport preview
- version comparison
- package export/import
- publish to Google Drive and authenticated catalog update
- rollback
- storage usage and media report

Local commands should validate, optimize/build, preview, package and publish. Support resumable upload and checksums. Credentials must be provided securely at runtime and never embedded in source or packages.

## 10. Admin and publishing

Admin should support draft import, audio/assets upload, validation status, preview, reviewer notes, approval, publish/unpublish, rollback, locale/version management, source/license review, usage estimates and upload retry.

API responsibilities: authorize, validate manifest and object references, record immutable version, update catalog pointer, provide lesson access metadata and progress. No LLM/TTS/media inference.

Google Drive responsibilities: private published media in an app-managed folder and resumable protected uploads. ArcTester API authorizes and proxies reads; do not rely on public sharing links, CDN cache headers or direct client credentials.

## 11. Learning interactions

Reusable types:
- single/multi choice, true/false
- numeric/formula entry
- fill blank, matching, ordering
- drag/drop or tap-to-place
- predict next state
- trace algorithm
- change parameter and observe
- identify misconception/error
- code-output prediction

Each interaction includes objective/concept tag, accessible prompt, answer/explanation, hints, retry policy, feedback animation, event IDs and mastery signal. Reuse existing ArcTester progress/mastery/XP where compatible. Keep learning recommendations transparent and do not claim adaptive ML before it is implemented and evaluated.

**Current checkpoint support:** single/multiple choice, true/false, ordering, prediction, trace, parameter-change and one-to-one matching are represented as validated declarative interaction types. Trace still uses the bounded single-answer option contract. Parameter-change has a validated bounded numeric control contract, numeric grading, and web/mobile numeric inputs with range, step, and increment/decrement controls. Server-owned lesson mastery/progress remains follow-up work. The published package answer keys are visible to the student client, so this runtime is formative practice—not a secure exam or authoritative mastery record.

## 12. Accessibility, performance and offline

### Accessibility
Captions/transcript; keyboard and screen-reader semantics; touch targets; contrast; reduced motion; no information conveyed by color/audio alone; pause/skip/replay; meaningful alt text; static fallback.

### Performance targets (initial, validate on devices)
- First scene starts without downloading the full lesson.
- Lazy-load scenes and preload only next scene.
- Reuse/cache common assets.
- Avoid large videos and duplicate images.
- Aim for 60 FPS on capable devices; gracefully simplify for low-end devices.
- Heavy computations must not block main thread.
- Cap scene object counts and provide fallback renderer.
- Measure startup, asset load, dropped frames, audio drift and memory.

### Offline
- Cache published lesson scripts and visual scenes in account-scoped SQLite.
- Download immutable narration audio to account-scoped app-private storage with SHA-256 verification and per-file/lesson size limits; validate unique asset/scene metadata and declared download lengths before persisting.
- Apply the selected narration playback rate to the actual audio player and use frequent playback status updates so the visual timeline follows audio time closely.
- Persist local audio paths with the cached lesson; play local audio without network access and clean up files when a lesson is removed. Keep each account's narration directory isolated so one account cannot delete another account's cached media.
- Roll back partial audio downloads and retain transcript/static-scene fallback when media is unavailable.

## 13. Rust/WASM boundary
Potential modules: graph/tree layout, algorithm trace, geometry/path generation, large simulations. Benchmark TypeScript first. Keep WASM API small/versioned, use serializable inputs/outputs, provide TS fallback, test memory/mobile compatibility and measure artifact size. Do not use Rust for basic UI state or ordinary SVG/CSS transitions.

## 14. Correctness, rights and content safety
- Explicit objectives and syllabus mapping.
- Explanation/worked-example checks against trusted sources.
- AI content remains draft until review.
- Question bank retains existing source and human approval rules.
- Validate formulas/code/diagrams against expected behavior.
- Keep citations and source notes in authoring metadata.
- Do not copy educational channels' artwork, characters, scripts or narration without permission.
- Verify third-party asset licenses and attribution.
- No arbitrary code execution from lesson packages.
- Minimize learner analytics and protect personal data.

## 15. Testing

### Unit
Schema, timeline constraints, action state, seek/pause determinism, asset resolution, glossary checks, answer evaluation, package hash/version.

### Integration
Manifest/scene loading, audio-animation sync, checkpoint pause/resume, asset fallback, publish/rollback, Google Drive integrity, progress mapping.

### Visual/audio
Golden screenshots; timing regression captures; clipping/silence/loudness checks; Telugu-English pronunciation review; caption alignment; reduced-motion/accessibility.

### Matrix
Low-end and modern Android; web desktop/mobile; slow network; offline after download; app background/foreground; audio interruptions.

## 16. Analytics and learning outcomes
Measure lesson start/completion, scene replay, checkpoint accuracy/retries, hints, audio replay/skip/speed, load failures, sync errors, exit point and concept-level later practice accuracy. Success is improved understanding and later question performance, not watch time alone.


## 10A. Admin MCP as a first-class authoring surface

Admin MCP must be able to create and manage the same ArcTester content that an administrator can create in the visual workspace. It is not a separate generator, renderer, storage system or privileged shortcut.

### Shared-engine rule
- The visual Admin Workspace and Admin MCP call the same versioned domain services, schemas, validators, persistence layer and publish workflow.
- Both produce the same declarative animation documents and lesson JSON packages.
- MCP-created content must open in the visual editors for inspection and further editing; editor-created content must be readable and editable through MCP tools.
- Preview uses the same client-side runtime used by students. MCP may request a preview/render report, but must not invent a second rendering implementation.
- All write operations enforce the same admin authorization, CSRF/security boundaries where applicable, audit logging, draft ownership and publication approval rules as the UI.

### MCP tool families
1. **Animation authoring:** create/update/duplicate animation documents; add/reorder scenes and layers; create and edit timeline tracks, keyframes, cues, transitions and supported primitives; validate; request preview metadata; save drafts.
2. **Lesson authoring:** create/update/duplicate lesson drafts; set objectives, syllabus mapping, sections and localization; add/reorder scenes; attach animations and assets; create checkpoints and interactions; validate and save drafts.
3. **Asset management:** search the ArcTester asset registry; inspect license/source/alt metadata; upload or attach approved assets; replace references without breaking immutable published versions.
4. **Review and publishing:** inspect validation reports and source evidence; submit drafts for human review; approve/publish only through the existing authorized workflow; inspect versions and rollback by moving the catalog pointer.
5. **Diagnostics:** inspect schema errors, missing assets, timeline conflicts, package integrity, playback diagnostics and learner-facing rendering compatibility.

### MCP safety and correctness
- Expose typed, narrow tools with explicit input/output schemas; no arbitrary code execution, JavaScript, eval, shell or unrestricted file access from lesson content.
- Validate every tool mutation server-side and return actionable field-level errors.
- Use idempotency keys or safe retry semantics for create/publish operations where duplicate execution is possible.
- Require explicit confirmation for destructive operations and publication actions where policy requires it.
- Keep draft generation separate from approval. AI-created material remains draft until reviewed under the same human approval policy as manually created content.
- Record actor, tool, target, before/after version and timestamp in the audit trail; never expose credentials or private Drive URLs.
- Apply rate limits, payload/scene/asset size limits and per-admin authorization.

### Delivery order
MCP capabilities are delivered alongside the corresponding engine stages: animation tools with the animation document model; lesson/scene tools with lesson authoring; asset tools with the asset registry; validation/preview tools with the shared runtime; and review/publish/version tools with the publishing workflow. Do not defer MCP until the end or create a parallel AI-only engine.

## 17. Roadmap

### Phase 0 — Audit and design
Audit existing lesson draft/static lesson/audio storage/study material/student flows; identify incomplete or overlapping work; finalize schema, asset conventions, Google Drive API contract and renderer/license spike.

### Phase 1 — Vertical slice
Player shell, scene runtime, 3–5 scene types, core primitives, static Google Drive package, scene audio/captions, one Stack or Queue lesson, one checkpoint, web + Android test.

### Phase 2 — Visual/audio quality
Asset registry, reusable visual kit, local TTS workflow, timing/caption editor, polished motion, reduced motion, glossary and narration review.

### Phase 3 — Interaction runtime
Reusable checkpoint types, prediction/trace, feedback/retry, XP/progress integration, analytics.

### Phase 4 — Local Studio
Editor, preview, validation, package export, local generation adapters, asset request/review, publish/rollback/versioning.

### Phase 5 — Content scale
Templates for data structures, algorithms, math, OS, DBMS, networks and other ECET topics; batch generate/review; reuse assets/glossary; localization.

### Phase 6 — Advanced runtime
Profile real scenes; Canvas where appropriate; Rust/WASM only for measured bottlenecks; offline lesson content and package metadata cache; verified narration audio downloads and local playback (mobile implementation in progress); advanced simulations and concept labs.

### Phase 7 — Adaptive learning
Connect mastery/review/readiness; recommend next lesson from evidence; show rationale; evaluate educational outcomes.

## 18. First prototype definition of done
A Stack or Queue lesson is ready when:
- 5–8 coherent animated scenes
- human-reviewed natural Telugu-English narration
- audio stored in Google Drive and statically served
- synchronized animation with pause/seek/replay
- captions and reduced-motion support
- at least three functional checkpoints
- useful explanations for wrong answers
- lesson progress recorded
- no production LLM/TTS inference
- package validation, upload and rollback tested
- acceptable low-end Android and slow-network behavior
- pilot learners improve on related practice questions

## 19. Immediate next steps
1. Audit current lesson-related code and unfinished audio storage before implementing new paths.
2. Finalize manifest and scene schema in a separate spec.
3. Compare SVG/CSS and Rive in a small renderer spike; verify licensing.
4. Audition local Telugu-English TTS with a fixed test script and human listening.
5. Build the Stack vertical slice end-to-end.
6. Benchmark before deciding whether Rust/WASM is justified.

**Architecture summary:** local authoring and generation; static immutable lesson packages; Google Drive media; PostgreSQL metadata/progress; React/TypeScript player; SVG/CSS and Rive/Lottie visuals; optional profiled Rust/WASM; no production LLM/TTS inference.
