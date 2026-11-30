# Animation timeline authoring

The Lesson Studio animation preview edits a scene's declarative `timeline` array. Every cue is an immutable JSON object with a scene-local `atMs` timestamp, an action, and optional target/value/duration/easing fields. Playback is deterministic: the same scene and timestamp produce the same visual state.

## Editing behavior

- **Add keyframe:** creates the selected property cue at the current preview playhead. New cues are sorted by timestamp.
- **Move cue:** the timeline scrub control moves one cue on a 50 ms grid, clamps it inside the scene, and keeps simultaneous cue order stable.
- **Duplicate cue:** copies the full cue into an independent object and places it 50 ms later. If that would exceed the scene, it places the copy 50 ms earlier instead. The duplicate remains inside the scene.
- **Edit duration/easing:** updates only the selected cue. Duration is bounded to the supported 100–10,000 ms range.
- **Remove cue:** deletes only the selected cue; all other cue data remains unchanged.
- **Camera pan/zoom:** diagram scenes can author a scene-level camera cue with X/Y offsets and zoom (0.5–3×), without assigning an item target. The same values remain editable on the cue after creation.

These editing helpers do not silently rewrite unrelated cues or auto-resolve conflicting animations. The timeline diagnostics remain responsible for reporting invalid targets, unsupported properties, out-of-range values, overlapping motion on the same property, and cues that run beyond the scene. Authors must resolve those diagnostics before publishing.

## Reduced motion

Reduced-motion playback preserves the final authored state while disabling transient emphasis and pulsing. It must never hide lesson information or make a scene impossible to understand.

## Verification

The web test suite covers stable ordering, snapped movement, scene-boundary clamping, independent duplication, duration bounds, removal, and preview integration. Android build and the full repository CI remain release gates for the PR.
