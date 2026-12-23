import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { request, API } from "./apiClient";
import { getLessonPositionRespectingCheckpoints, getSceneAnimationState } from "./lessonAnimation";
import { audioClockToTimelineMs } from "./lessonAudioWaveform";

type TimelineAction = {
  atMs: number;
  action: "reveal_item" | "highlight_item" | "reveal_step" | "highlight_step" | "reveal_connection" | "highlight_connection" | "emphasize_text" | "move_item" | "scale_item" | "rotate_item" | "fade_item" | "morph_item" | "pulse_item" | "camera_transform";
  targetIndex?: number;
  durationMs?: number;
  easing?: "linear" | "ease_in" | "ease_out" | "ease_in_out";
  x?: number;
  y?: number;
  scale?: number;
  rotationDeg?: number;
  opacity?: number;
  shape?: "square" | "rounded" | "pill";
};
type Scene = {
  sceneType: "title_card" | "text_reveal" | "diagram" | "equation" | "step_sequence" | "checkpoint";
  title: string;
  narration: string;
  onScreenText: string;
  durationMs: number;
  visual: { label: string; items: string[]; connections: { from: string; to: string; label: string }[]; equation: string; steps: string[] };
  timeline?: TimelineAction[];
  captions?: { startMs: number; endMs: number; text: string }[];
  interaction?: { type: "single_choice" | "multiple_choice" | "true_false" | "ordering" | "predict_next_state" | "trace" | "parameter_change" | "matching"; prompt: string; options: string[]; matchingPrompts?: string[]; parameterControl?: { name: string; min: number; max: number; step: number; initialValue: number; tolerance?: number; unit?: string }; traceControl?: { variables: string[]; initialState: string[] }; explanation: string; hint?: string; allowRetry?: boolean; maxAttempts?: number };
};
type LessonScript = { title: string; learningObjectives: string[]; sections: { heading: string; explanation: string; example: string; teacherCue: string }[]; keyTakeaways: string[]; groundingNotes: string[] };
type Lesson = {
  id: string;
  title: string;
  subject: string;
  topic: string;
  script: LessonScript;
  storyboard: { scenes: Scene[] };
};
type LessonSummary = {
  id: string; title: string; subject: string; topic: string; updatedAt: string; recommendation?: string;
  package: { versionId: string; version: number; schemaVersion: number; manifestSha256: string } | null;
};
type LessonManifest = {
  packageSchemaVersion: number; lessonId: string; versionId: string;
  scenes: { sceneId: string; position: number; durationMs: number }[];
  assets?: { assetId: string; sceneId?: string; role: string; mimeType: string; sha256: string }[];
};
type LessonPackagePayload = {
  manifest: LessonManifest;
  scenes: { sceneId: string; position: number; scene: Scene }[];
};

function revokeLessonObjectUrl(url: string) {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
}

export default function StudentWebLessonPlayer({ reduceMotion = false }: { reduceMotion?: boolean } = {}) {
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [active, setActive] = useState<Lesson | null>(null);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [openingLessonId, setOpeningLessonId] = useState("");
  const [error, setError] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioError, setAudioError] = useState("");
  const [activePackage, setActivePackage] = useState<{ versionId: string; audioAssets: NonNullable<LessonManifest["assets"]> } | null>(null);
  const [timelineMs, setTimelineMs] = useState(0);
  const [animationPlaying, setAnimationPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [interactionSelection, setInteractionSelection] = useState<number[]>([]);
  const [parameterInput, setParameterInput] = useState("");
  const [traceStateInputs, setTraceStateInputs] = useState<string[]>([]);
  const [interactionAttempts, setInteractionAttempts] = useState(0);
  const [interactionFeedback, setInteractionFeedback] = useState<{ correct: boolean; canRetry: boolean; hint: string; explanation: string } | null>(null);
  const [guidance, setGuidance] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submission = useRef(0);
  const [completedCheckpointIndices, setCompletedCheckpointIndices] = useState<Set<number>>(new Set());
  const animationBaseRef = useRef(0);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [query, setQuery] = useState("");
  const audioUrlRef = useRef<string | null>(null);
  const narrationRequestRef = useRef(0);
  const progressSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const progressSyncLessonRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await request<{ ok: boolean; lessons: LessonSummary[] }>("/lessons");
      setLessons(Array.isArray(result.lessons) ? result.lessons : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load published lessons.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    // Capture the URL owned by this audio instance. Reading the mutable ref in
    // cleanup can revoke a newer URL created just before React runs this effect.
    const objectUrl = audioUrlRef.current;
    return () => {
      audio?.pause();
      if (objectUrl) {
        revokeLessonObjectUrl(objectUrl);
        if (audioUrlRef.current === objectUrl) audioUrlRef.current = null;
      }
    };
  }, [audio]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(query.matches);
    const change = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener?.("change", change);
    return () => query.removeEventListener?.("change", change);
  }, []);

  useEffect(() => {
    const initialTime = pendingSeekTimeRef.current ?? 0;
    pendingSeekTimeRef.current = null;
    setTimelineMs(initialTime);
    animationBaseRef.current = initialTime;
    setAnimationPlaying(false);
    setInteractionSelection([]);
    const parameterControl = active?.storyboard.scenes[sceneIndex]?.interaction?.parameterControl;
    setParameterInput(parameterControl ? String(parameterControl.initialValue) : "");
    const traceControl = active?.storyboard.scenes[sceneIndex]?.interaction?.traceControl;
    setTraceStateInputs(traceControl ? traceControl.variables.map(() => "") : []);
    submission.current += 1;
    setSubmitting(false);
    setInteractionAttempts(0);
    setInteractionFeedback(null);
  }, [active?.id, active?.storyboard.scenes, sceneIndex]);

  useEffect(() => {
    const currentScene = active?.storyboard.scenes[sceneIndex];
    if (!animationPlaying || !currentScene) return;
    let frame = 0;
    let startedAt: number | null = null;
    const tick = (now: number) => {
      if (startedAt === null) startedAt = now;
      const next = Math.min(currentScene.durationMs, animationBaseRef.current + now - startedAt);
      setTimelineMs(next);
      if (next >= currentScene.durationMs) {
        animationBaseRef.current = currentScene.durationMs;
        setAnimationPlaying(false);
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [animationPlaying, active?.id, sceneIndex]);


  useEffect(() => {
    const versionId = activePackage?.versionId;
    if (!active || !versionId) {
      progressSyncLessonRef.current = null;
      return;
    }
    const lessonKey = `${active.id}:${versionId}`;
    if (progressSyncLessonRef.current !== lessonKey) {
      progressSyncLessonRef.current = lessonKey;
      return;
    }
    const url = `/lessons/${encodeURIComponent(active.id)}/versions/${encodeURIComponent(versionId)}/progress`;
    const payload = JSON.stringify({ sceneIndex });
    progressSyncQueueRef.current = progressSyncQueueRef.current
      .then(async () => { await request(url, { method: "POST", body: payload }); })
      .catch(() => { /* Keep lesson playback available when progress sync is temporarily unavailable. */ });
  }, [active?.id, activePackage?.versionId, sceneIndex]);

  const subjects = useMemo(() => [...new Set(lessons.map((lesson) => lesson.subject))].sort(), [lessons]);
  const filtered = useMemo(() => lessons.filter((lesson) =>
    (subjectFilter === "all" || lesson.subject === subjectFilter) &&
    (query.trim() === "" || [lesson.title, lesson.subject, lesson.topic].some((value) => value.toLowerCase().includes(query.trim().toLowerCase())))
  ), [lessons, subjectFilter, query]);
  const scene = active?.storyboard.scenes[sceneIndex] ?? null;
  const duration = active ? active.storyboard.scenes.reduce((sum, item) => sum + Math.max(0, item.durationMs), 0) : 0;
  const elapsed = active ? active.storyboard.scenes.slice(0, sceneIndex).reduce((sum, item) => sum + Math.max(0, item.durationMs), 0) : 0;
  const progress = duration > 0 ? Math.round((elapsed + timelineMs) / duration * 100) : 0;
  const animationState = scene ? getSceneAnimationState(scene, timelineMs, reducedMotion || reduceMotion) : null;
  const activeCaption = scene?.captions?.find((caption) => timelineMs >= caption.startMs && timelineMs < caption.endMs)?.text ?? "";

  const close = () => { narrationRequestRef.current += 1; audio?.pause(); setAudio(null); setAnimationPlaying(false); setTimelineMs(0); setActive(null); setActivePackage(null); setSceneIndex(0); setShowNotes(false); setAudioError(""); };
  const chooseLesson = async (summary: LessonSummary) => {
    narrationRequestRef.current += 1;
    setGuidance("");
    setOpeningLessonId(summary.id);
    setError("");
    audio?.pause(); setAudio(null); setAudioBusy(false); setAnimationPlaying(false); setTimelineMs(0); animationBaseRef.current = 0; setShowNotes(false); setAudioError("");
    try {
      let lesson: Lesson;
      let packagePlayback: { versionId: string; audioAssets: NonNullable<LessonManifest["assets"]> } | null = null;
      if (summary.package) {
        const packagePath = `/lessons/${encodeURIComponent(summary.id)}/versions/${encodeURIComponent(summary.package.versionId)}/package`;
        const [scriptResult, packageResult] = await Promise.all([
          request<{ ok: boolean; script: LessonScript }>(`/lessons/${encodeURIComponent(summary.id)}/script`),
          request<LessonPackagePayload>(packagePath),
        ]);
        const manifest = packageResult.manifest;
        if (manifest.lessonId !== summary.id || manifest.versionId !== summary.package.versionId || manifest.packageSchemaVersion !== summary.package.schemaVersion || !Array.isArray(manifest.scenes) || manifest.scenes.length === 0 || !Array.isArray(packageResult.scenes) || packageResult.scenes.length !== manifest.scenes.length) {
          throw new Error("Published lesson package metadata is invalid.");
        }
        const orderedScenes = [...packageResult.scenes].sort((a, b) => a.position - b.position);
        const scenes = orderedScenes.map((entry) => {
          const descriptor = manifest.scenes.find((item) => item.sceneId === entry.sceneId && item.position === entry.position);
          if (!descriptor || entry.scene.durationMs !== descriptor.durationMs || entry.sceneId !== descriptor.sceneId) throw new Error("A published lesson scene failed validation.");
          return entry.scene;
        });
        lesson = { id: summary.id, title: summary.title, subject: summary.subject, topic: summary.topic, script: scriptResult.script, storyboard: { scenes } };
        packagePlayback = { versionId: summary.package.versionId, audioAssets: Array.isArray(manifest.assets) ? manifest.assets.filter((asset) => asset.role === "AUDIO" && typeof asset.sceneId === "string") : [] };
      } else {
        const result = await request<{ ok: boolean; lesson: Lesson }>(`/lessons/${encodeURIComponent(summary.id)}`);
        lesson = result.lesson;
      }
      let restoredSceneIndex = 0;
      let restoredCheckpointSceneIds: string[] = [];
      if (packagePlayback) {
        try {
          const remote = await request<{ progress?: { currentSceneIndex?: unknown; completedAt?: string | null } | null; guidance?: string; completedCheckpointSceneIds?: string[] }>(`/lessons/${encodeURIComponent(lesson.id)}/versions/${encodeURIComponent(packagePlayback.versionId)}/progress`);
          if (typeof remote.guidance === "string") setGuidance(remote.guidance);
          if (typeof remote.progress?.currentSceneIndex === "number" && Number.isInteger(remote.progress.currentSceneIndex)) {
            restoredSceneIndex = Math.max(0, Math.min(lesson.storyboard.scenes.length - 1, remote.progress.currentSceneIndex));
          }
          restoredCheckpointSceneIds = Array.isArray(remote.completedCheckpointSceneIds) ? remote.completedCheckpointSceneIds : [];
        } catch { /* A progress read failure must not prevent lesson playback. */ }
      }
      setActive(lesson);
      setCompletedCheckpointIndices(new Set(restoredCheckpointSceneIds.flatMap((sceneId) => {
        const sceneNumber = Number(sceneId.slice("scene_".length));
        return sceneId.startsWith("scene_") && Number.isInteger(sceneNumber) ? [sceneNumber - 1] : [];
      }).filter((index) => Number.isInteger(index) && index >= 0 && index < lesson.storyboard.scenes.length)));
      setActivePackage(packagePlayback);
      const blockedAt = lesson.storyboard.scenes.findIndex((item, index) =>
        index < restoredSceneIndex && !!item.interaction && !restoredCheckpointSceneIds.includes("scene_" + (index + 1)));
      setSceneIndex(blockedAt < 0 ? restoredSceneIndex : blockedAt);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open this lesson.");
    } finally {
      setOpeningLessonId("");
    }
  };
  const move = (next: number) => {
    if (!active) return;
    narrationRequestRef.current += 1;
    audio?.pause(); setAudio(null); setAudioBusy(false); setAnimationPlaying(false); setTimelineMs(0); animationBaseRef.current = 0; setAudioError("");
    if (next >= active.storyboard.scenes.length) { close(); return; }
    setSceneIndex(Math.max(0, Math.min(next, active.storyboard.scenes.length - 1)));
  };
  const seekLesson = (timeMs: number) => {
    if (!active) return;
    const position = getLessonPositionRespectingCheckpoints(active.storyboard.scenes, timeMs, sceneIndex, completedCheckpointIndices);
    narrationRequestRef.current += 1;
    audio?.pause();
    setAudio(null);
    setAudioBusy(false);
    setAnimationPlaying(false);
    setAudioError("");
    pendingSeekTimeRef.current = position.sceneIndex === sceneIndex ? null : position.sceneTimeMs;
    animationBaseRef.current = position.sceneTimeMs;
    setTimelineMs(position.sceneTimeMs);
    setSceneIndex(position.sceneIndex);
  };

  const playNarration = async () => {
    if (!active || !scene) return;
    const requestId = ++narrationRequestRef.current;
    const sceneDuration = scene.durationMs;
    setAudioBusy(true);
    setAudioError("");
    setAnimationPlaying(false);
    setTimelineMs(0);
    animationBaseRef.current = 0;
    audio?.pause();

    let player: HTMLAudioElement | null = null;
    let objectUrl: string | null = null;
    const isCurrent = () => narrationRequestRef.current === requestId;

    try {
      const packagedAsset = activePackage?.audioAssets.find((asset) => asset.sceneId === `scene_${sceneIndex + 1}`);
      const audioPath = packagedAsset && activePackage
        ? `/lessons/${encodeURIComponent(active.id)}/versions/${encodeURIComponent(activePackage.versionId)}/objects/${encodeURIComponent(packagedAsset.assetId)}`
        : `/lessons/${encodeURIComponent(active.id)}/scenes/${sceneIndex}/audio`;
      const response = await fetch(API + audioPath, { credentials: "include" });
      if (!isCurrent()) return;
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(typeof body.error === "string" ? body.error : "Narration is unavailable.");
      }

      objectUrl = URL.createObjectURL(await response.blob());
      if (!isCurrent()) {
        revokeLessonObjectUrl(objectUrl);
        return;
      }
      audioUrlRef.current = objectUrl;
      player = new Audio(objectUrl);

      let visualFrame = 0;
      const syncTimeline = () => {
        if (!isCurrent() || audioUrlRef.current !== objectUrl || !player) return;
        const current = audioClockToTimelineMs(player.currentTime, sceneDuration);
        setTimelineMs(current);
        animationBaseRef.current = current;
      };
      const stopVisualClock = () => {
        if (visualFrame) window.cancelAnimationFrame(visualFrame);
        visualFrame = 0;
      };
      const tickVisualClock = () => {
        syncTimeline();
        if (!player || player.paused || player.ended || !isCurrent()) {
          stopVisualClock();
          return;
        }
        visualFrame = window.requestAnimationFrame(tickVisualClock);
      };
      const startVisualClock = () => {
        stopVisualClock();
        syncTimeline();
        visualFrame = window.requestAnimationFrame(tickVisualClock);
      };
      const pauseVisualClock = () => {
        stopVisualClock();
        syncTimeline();
        if (isCurrent()) setAnimationPlaying(false);
      };

      // The media element is the sole clock while narration is active. Buffering,
      // interruptions and pause events must never let the RAF clock drift ahead.
      player.ontimeupdate = syncTimeline;
      player.onseeking = syncTimeline;
      player.onseeked = syncTimeline;
      player.onwaiting = pauseVisualClock;
      player.onstalled = pauseVisualClock;
      player.onpause = () => { if (isCurrent()) setSpeaking(false); pauseVisualClock(); };
      player.onplaying = () => {
        if (isCurrent()) setSpeaking(true);
        startVisualClock();
        if (isCurrent()) setAnimationPlaying(false);
      };
      player.onended = () => {
        stopVisualClock();
        if (!isCurrent() || audioUrlRef.current !== objectUrl) return;
        setTimelineMs(sceneDuration);
        animationBaseRef.current = sceneDuration;
        setAnimationPlaying(false);
      };
      player.onerror = () => {
        stopVisualClock();
        if (!isCurrent() || audioUrlRef.current !== objectUrl) return;
        setAudioError("Narration playback failed. Try playing it again.");
        pauseVisualClock();
      };

      player.playbackRate = speed;
      if (timelineMs > 0 && timelineMs < sceneDuration) player.currentTime = timelineMs / 1000;
      setAudio(player);
      await player.play();
    } catch (cause) {
      if (isCurrent()) {
        setAudioError(cause instanceof Error ? cause.message : "Could not play narration.");
        setAnimationPlaying(false);
        if (player) {
          player.pause();
          setAudio(null);
        }
        if (objectUrl) {
          revokeLessonObjectUrl(objectUrl);
          if (audioUrlRef.current === objectUrl) audioUrlRef.current = null;
        }
      }
    } finally {
      if (isCurrent()) setAudioBusy(false);
    }
  };

  const toggleAnimation = () => {
    if (animationPlaying) {
      animationBaseRef.current = timelineMs;
      setAnimationPlaying(false);
      return;
    }
    audio?.pause();
    const currentDuration = active?.storyboard.scenes[sceneIndex]?.durationMs ?? 0;
    const startAt = timelineMs >= currentDuration ? 0 : timelineMs;
    animationBaseRef.current = startAt;
    setTimelineMs(startAt);
    setAnimationPlaying(true);
  };

  const submitLessonInteraction = async () => {
    if (submitting || completedCheckpointIndices.has(sceneIndex)) return;
    const interaction = scene?.interaction;
    if (!interaction || interactionFeedback?.correct) return;
    if (!activePackage) {
      setError("This lesson needs a published checkpoint package. Ask your instructor to update it.");
      return;
    }
    const body: { requestId: string; selectedOptionIndices?: number[]; submittedValue?: number; submittedState?: string[] } = {
      requestId: crypto.randomUUID(),
    };
    if (interaction.type === "parameter_change") {
      if (parameterInput.trim() === "" || !Number.isFinite(Number(parameterInput))) return;
      body.submittedValue = Number(parameterInput);
    } else if (interaction.type === "trace" && interaction.traceControl) {
      body.submittedState = traceStateInputs;
    } else {
      body.selectedOptionIndices = interactionSelection;
    }
    const token = ++submission.current;
    setSubmitting(true);
    setError("");
    try {
      const result = await request<{ correct: boolean; canRetry: boolean; attemptsRemaining: number; attemptNumber: number; explanation?: string; guidance?: string }>(
        `/lessons/${encodeURIComponent(active!.id)}/versions/${encodeURIComponent(activePackage.versionId)}/checkpoints/scene_${sceneIndex + 1}/attempts`,
        { method: "POST", body: JSON.stringify(body) },
      );
      if (token !== submission.current) return;
      setGuidance(result.guidance ?? "");
      setInteractionAttempts(result.attemptNumber);
      setInteractionFeedback({
        correct: result.correct,
        canRetry: result.canRetry,
        hint: !result.correct ? interaction.hint ?? "" : "",
        explanation: result.explanation ?? "",
      });
      if (result.correct || !result.canRetry) setCompletedCheckpointIndices((current) => new Set([...current, sceneIndex]));
    } catch (cause) {
      if (token === submission.current) setError(cause instanceof Error ? cause.message : "Could not submit this checkpoint.");
    } finally {
      if (token === submission.current) setSubmitting(false);
    }
  };

  if (active && scene) {
    return <main className="web-lesson-player stack" aria-label="Lesson player">
      <header className="web-lesson-player-header">
        <button type="button" className="ghost" onClick={close}>← Lesson library</button>
        <div><p className="eyebrow">{active.subject} · {active.topic}</p><h1>{active.title}</h1></div>
        <span className="pill">Scene {sceneIndex + 1} / {active.storyboard.scenes.length}</span>
      </header>
      <label className="web-lesson-seek-control">Jump to any point in this lesson
        <input type="range" aria-label="Seek lesson timeline" min={0} max={Math.max(1, duration)} step={100} value={Math.min(duration, elapsed + timelineMs)} onChange={(event) => seekLesson(Number(event.target.value))} />
        <span className="muted">{Math.floor((elapsed + timelineMs) / 60000)}:{String(Math.floor((elapsed + timelineMs) / 1000) % 60).padStart(2, "0")} / {Math.floor(duration / 60000)}:{String(Math.floor(duration / 1000) % 60).padStart(2, "0")}</span>
      </label>
      <div className="web-lesson-progress" role="progressbar" aria-label="Lesson timeline progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: progress + "%" }} /></div>
      <section className="panel web-lesson-scene" aria-live="polite">
        <div className="web-lesson-scene-meta"><span className="pill">{scene.sceneType.replace(/_/g, " ")}</span><span className="muted">{Math.ceil(scene.durationMs / 1000)} sec</span></div>
        <h2>{scene.title}</h2>
        {guidance && <p className="muted" role="status">{guidance}</p>}
        {error && <p role="alert">{error}</p>}
        {scene.onScreenText ? <p className={`web-lesson-onscreen${animationState?.emphasizeText ? " is-emphasized" : ""}`}>{scene.onScreenText}</p> : null}
        {activeCaption ? <p className="web-lesson-caption" role="status" aria-label="Synchronized caption">{activeCaption}</p> : null}
        {scene.sceneType === "diagram" && scene.visual.items.length ? <div className="web-lesson-diagram" aria-label={scene.visual.label || "Lesson diagram"} style={{ transform: `translate(${animationState?.camera.x ?? 0}px, ${animationState?.camera.y ?? 0}px) scale(${animationState?.camera.scale ?? 1})`, transformOrigin: "center center" }}>
          {scene.visual.items.map((item, index) => {
            const visible = animationState?.visibleItems.has(index) ?? true;
            const highlighted = animationState?.highlightedItems.has(index) ?? false;
            const motion = animationState?.itemMotion[index];
            const visualOpacity = (visible ? 1 : 0) * (motion?.opacity ?? 1);
            const transform = `translate(${motion?.x ?? 0}px, ${motion?.y ?? 0}px) scale(${(motion?.scale ?? 1) * (motion?.pulseScale ?? 1)}) rotate(${motion?.rotationDeg ?? 0}deg)`;
            return <div className={`web-lesson-diagram-item${visible ? "" : " is-hidden"}${highlighted ? " is-highlighted" : ""}`} key={item} aria-hidden={!visible || visualOpacity < 0.05} style={{ opacity: visualOpacity, transform, borderRadius: `${motion?.borderRadius ?? 12}px` }}><span>{index + 1}</span><strong>{item}</strong></div>;
          })}
          {scene.visual.connections.length ? <ul>{scene.visual.connections.map((connection, index) => {
            const visible = animationState?.visibleConnections.has(index) ?? true;
            const highlighted = animationState?.highlightedConnections.has(index) ?? false;
            return <li className={visible ? (highlighted ? "is-highlighted" : "") : "is-hidden"} aria-hidden={!visible} key={index}>{connection.from} <span aria-hidden="true">→</span> {connection.to}{connection.label ? <small> · {connection.label}</small> : null}</li>;
          })}</ul> : null}
        </div> : null}
        {scene.sceneType === "equation" && scene.visual.equation ? <div className="web-lesson-equation">{scene.visual.equation}</div> : null}
        {scene.sceneType === "step_sequence" && scene.visual.steps.length ? <ol className="web-lesson-steps">{scene.visual.steps.map((step, index) => {
          const visible = animationState?.visibleSteps.has(index) ?? true;
          const highlighted = animationState?.highlightedSteps.has(index) ?? false;
          return <li className={`${visible ? "" : "is-hidden"}${highlighted ? " is-highlighted" : ""}`} key={index} aria-hidden={!visible}><span>{index + 1}</span>{step}</li>;
        })}</ol> : null}
        {scene.sceneType === "checkpoint" ? <div className="notice web-lesson-checkpoint">
          {completedCheckpointIndices.has(sceneIndex) && !interactionFeedback
            ? <p role="status">Checkpoint already completed. Continue to the next scene or review the notes.</p>
            : scene.interaction ? <div className="stack" aria-label="Lesson checkpoint">
            <strong>{scene.interaction.prompt}</strong>
            <p className="muted">{scene.interaction.type.replace(/_/g, " ")} · Attempt {Math.min(interactionAttempts + (interactionFeedback ? 0 : 1), scene.interaction.maxAttempts ?? 3)} of {scene.interaction.maxAttempts ?? 3}</p>
            {scene.interaction.type === "parameter_change" && scene.interaction.parameterControl ? <div className="stack" aria-label="Numeric parameter control">
              <label htmlFor="lesson-parameter-value">{scene.interaction.parameterControl.name}{scene.interaction.parameterControl.unit ? ` (${scene.interaction.parameterControl.unit})` : ""}</label>
              <input id="lesson-parameter-value" type="number" inputMode="decimal" min={scene.interaction.parameterControl.min} max={scene.interaction.parameterControl.max} step={scene.interaction.parameterControl.step} value={parameterInput} disabled={!!interactionFeedback && !interactionFeedback.canRetry} onChange={(event) => { setParameterInput(event.target.value); setInteractionFeedback(null); }} aria-describedby="lesson-parameter-range" />
              <p id="lesson-parameter-range" className="muted">Range: {scene.interaction.parameterControl.min} to {scene.interaction.parameterControl.max} · Step: {scene.interaction.parameterControl.step}</p>
            </div> : scene.interaction.type === "trace" && scene.interaction.traceControl ? <div className="stack" aria-label="Trace state controls">
              <div className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
                <p className="muted">Enter the final value for each variable. Initial values are shown for reference.</p>
                <span className="pill" role="status">{traceStateInputs.filter((value) => value.trim() !== "").length} / {scene.interaction.traceControl.variables.length} filled</span>
              </div>
              <div className="stack" role="group" aria-label="Trace final state">
                {scene.interaction.traceControl.variables.map((variable, index) => <label key={variable} htmlFor={`lesson-trace-${index}`}>{variable}
                  <span className="muted">Initial: <code>{scene.interaction!.traceControl!.initialState[index] ?? "—"}</code></span>
                  <input id={`lesson-trace-${index}`} type="text" value={traceStateInputs[index] ?? ""} disabled={!!interactionFeedback && !interactionFeedback.canRetry} onChange={(event) => {
                    const next = [...traceStateInputs]; next[index] = event.target.value; setTraceStateInputs(next); setInteractionFeedback(null);
                  }} aria-label={`Final value for ${variable}`} />
                </label>)}
              </div>
              <button type="button" className="ghost" disabled={traceStateInputs.every((value) => value === "") || (!!interactionFeedback && !interactionFeedback.canRetry)} onClick={() => { setTraceStateInputs(scene.interaction!.traceControl!.variables.map(() => "")); setInteractionFeedback(null); }}>Clear trace answers</button>
            </div> : scene.interaction.type === "matching" && scene.interaction.matchingPrompts ? scene.interaction.matchingPrompts.map((prompt, promptIndex) => {
              const selections = interactionSelection.length === scene.interaction!.matchingPrompts!.length ? interactionSelection : Array(scene.interaction!.matchingPrompts!.length).fill(-1);
              return <div key={promptIndex} className="stack">
                <strong>{prompt}</strong>
                <div className="row" role="group" aria-label={`Matches for ${prompt}`}>
                  {scene.interaction!.options.map((option, optionIndex) => {
                    const selected = selections[promptIndex] === optionIndex;
                    const used = selections.some((value, rowIndex) => rowIndex !== promptIndex && value === optionIndex);
                    return <button key={optionIndex} type="button" className={selected ? "primary" : "ghost"} disabled={(!!interactionFeedback && !interactionFeedback.canRetry) || used} aria-pressed={selected} onClick={() => {
                      setInteractionFeedback(null);
                      setInteractionSelection(current => {
                        const next = current.length === scene.interaction!.matchingPrompts!.length ? [...current] : Array(scene.interaction!.matchingPrompts!.length).fill(-1);
                        next[promptIndex] = optionIndex;
                        return next;
                      });
                    }}>{option}</button>;
                  })}
                </div>
              </div>;
            }) : scene.interaction.options.map((option, index) => {
              const selected = interactionSelection.includes(index);
              return <button key={index} type="button" className={selected ? "primary" : "ghost"} disabled={!!interactionFeedback && !interactionFeedback.canRetry} aria-pressed={selected} onClick={() => {
                setInteractionFeedback(null);
                setInteractionSelection(current => {
                  if (scene.interaction?.type === "ordering" || scene.interaction?.type === "multiple_choice") return current.includes(index) ? current.filter(value => value !== index) : [...current, index];
                  return [index];
                });
              }}>{scene.interaction?.type === "ordering" && selected ? (interactionSelection.indexOf(index) + 1) + ". " : ""}{option}</button>;
            })}
            {scene.interaction.type === "ordering" ? <p className="muted">Tap options in the order they should appear. Tap again to remove an option.</p> : null}
            {scene.interaction.type === "matching" ? <p className="muted">Match every prompt to a different option.</p> : null}
            {submitting ? <span role="status">Checking answer…</span> : !interactionFeedback ? <button type="button" className="primary" disabled={scene.interaction.type === "parameter_change" ? parameterInput.trim() === "" || !Number.isFinite(Number(parameterInput)) : scene.interaction.type === "trace" && scene.interaction.traceControl ? traceStateInputs.length !== scene.interaction.traceControl.variables.length || traceStateInputs.some(value => value.trim() === "") : scene.interaction.type === "matching" ? interactionSelection.length !== scene.interaction.matchingPrompts?.length || interactionSelection.some(value => value < 0) : interactionSelection.length === 0} onClick={submitLessonInteraction}>Check answer</button> : <div role="status" className={interactionFeedback.correct ? "success" : "error"}>
              <strong>{interactionFeedback.correct ? "Correct!" : "Not quite."}</strong>
              {interactionFeedback.hint ? <p>Hint: {interactionFeedback.hint}</p> : null}
              <p>{interactionFeedback.explanation}</p>
              {interactionFeedback.canRetry ? <button type="button" className="ghost" onClick={() => { setInteractionSelection([]); if (scene.interaction?.traceControl) setTraceStateInputs(scene.interaction.traceControl.variables.map(() => "")); setInteractionFeedback(null); }}>Try again</button> : null}
            </div>}
          </div> : <p>Pause and recall the key idea before finishing this lesson.</p>}
        </div> : null}
        <p className="web-lesson-narration">{scene.narration}</p>
        <div className="row web-lesson-audio">
          <button type="button" className="ghost" disabled={audioBusy} onClick={() => void playNarration()}>{audioBusy ? "Loading narration…" : "▶ Play narration"}</button>
          <button type="button" className="ghost" onClick={toggleAnimation} >{animationPlaying ? "Pause animation" : timelineMs >= scene.durationMs ? "Replay animation" : "Play animation"}</button>
          {audio && <button type="button" className="ghost" onClick={() => {
            narrationRequestRef.current += 1;
            audio.pause();
            setSpeaking(false);
            setAudio(null);
          }}>Stop audio</button>}
          <label>Speed <select value={speed} disabled={audioBusy} onChange={event => {
            const rate = Number(event.target.value);
            setSpeed(rate);
            if (audio) audio.playbackRate = rate;
          }}>{[0.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}</select></label>
          {audio && <button type="button" className="ghost" onClick={() => {
            if (!audio.paused) audio.pause();
            else {
              setAnimationPlaying(false);
              void audio.play().catch(() => setAudioError("Could not resume narration."));
            }
          }}>{speaking ? "Pause narration" : "Resume narration"}</button>}
          <span className="muted">{Math.floor(timelineMs / 1000)}s / {Math.ceil(scene.durationMs / 1000)}s</span>
          {audioError ? <p className="error" role="alert">{audioError}</p> : null}
        </div>
      </section>
      <section className="panel web-lesson-notes">
        <button type="button" className="ghost" aria-expanded={showNotes} onClick={() => setShowNotes((value) => !value)}>{showNotes ? "Hide lesson notes" : "Read lesson notes"}</button>
        {showNotes ? <div className="stack">
          <h2>{active.script.title}</h2>
          <h3>Learning objectives</h3><ul>{active.script.learningObjectives.map((item) => <li key={item}>{item}</li>)}</ul>
          {active.script.sections.map((section, index) => <article key={index}><h3>{section.heading}</h3><p>{section.explanation}</p>{section.example ? <p><strong>Example:</strong> {section.example}</p> : null}{section.teacherCue ? <p className="muted">{section.teacherCue}</p> : null}</article>)}
          <h3>Key takeaways</h3><ul>{active.script.keyTakeaways.map((item) => <li key={item}>{item}</li>)}</ul>
          {active.script.groundingNotes.length ? <p className="muted">Source notes: {active.script.groundingNotes.join(" · ")}</p> : null}
        </div> : null}
      </section>
      <footer className="web-lesson-controls">
        <button type="button" className="ghost" disabled={sceneIndex === 0} onClick={() => move(sceneIndex - 1)}>← Previous scene</button>
        <span className="muted">{Math.floor(elapsed / 60000)}:{String(Math.floor(elapsed / 1000) % 60).padStart(2, "0")} elapsed</span>
        <button type="button" className="primary" disabled={!!scene.interaction && !completedCheckpointIndices.has(sceneIndex) && interactionFeedback?.correct !== true && interactionFeedback?.canRetry !== false} onClick={() => move(sceneIndex + 1)}>{sceneIndex === active.storyboard.scenes.length - 1 ? "Finish lesson" : "Next scene →"}</button>
      </footer>
    </main>;
  }

  return <main className="web-lesson-library stack">
    <section className="panel">
      <div className="panel-header"><div><p className="eyebrow">STUDY AT YOUR PACE</p><h1>Lesson library</h1><p className="muted">Published visual lessons with guided scenes, examples, and narration.</p></div><span className="pill">{lessons.length} lessons</span></div>
      <div className="row web-lesson-filters"><label>Search lessons<input aria-label="Search lessons" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Title, subject or topic" /></label><label>Subject<select aria-label="Filter by subject" value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)}><option value="all">All subjects</option>{subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label><button type="button" className="ghost" disabled={loading} onClick={() => void refresh()}>Refresh</button></div>
      {error ? <div className="student-load-error" role="alert"><div><strong>Could not load lessons</strong><p>{error}</p></div><button type="button" className="ghost" onClick={() => void refresh()}>Retry</button></div> : null}
      {loading ? <p className="muted" role="status">Loading published lessons…</p> : null}
      {!loading && !error && lessons.length === 0 ? <div className="notice">No published lessons are available yet. Check back after a lesson has been reviewed and published.</div> : null}
      {!loading && !error && lessons.length > 0 && filtered.length === 0 ? <p className="muted">No lessons match these filters.</p> : null}
    </section>
    <div className="web-lesson-card-grid">{filtered.map((lesson) => <article className="panel web-lesson-card" key={lesson.id}><div><p className="eyebrow">{lesson.subject} · {lesson.topic}</p><h2>{lesson.title}</h2>{lesson.recommendation && <strong>{lesson.recommendation}</strong>}<p className="muted">{lesson.package ? `Published package · Version ${lesson.package.version}` : "Published lesson"}</p></div><button type="button" className="primary" aria-label="Start lesson" disabled={openingLessonId === lesson.id} onClick={() => void chooseLesson(lesson)}>{openingLessonId === lesson.id ? "Loading lesson…" : "Start lesson →"}</button></article>)}</div>
  </main>;
}
