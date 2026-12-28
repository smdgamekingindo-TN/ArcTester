import AdminStudentPicker from "./AdminStudentPicker";
import AdminLessonAssetBrowser from "./AdminLessonAssetBrowser";
import { useEffect, useMemo, useRef, useState } from "react";
import { AP_DIPLOMA_BRANCHES } from "./polytechnicCatalog";
import { diagnoseSceneTimeline } from "./lessonTimelineDiagnostics";
import type { MorphShape, TimelineAction } from "./lessonAnimation";
import LessonAnimationPreview from "./LessonAnimationPreview";
import LessonAudioWaveform from "./LessonAudioWaveform";
import "./LessonStudioOverview.css";
import { addLessonScene, duplicateLessonScene, moveLessonScene, removeLessonScene } from "./lessonSceneEditor";
import { validateLessonForPublishing } from "./lessonAuthoringValidation";

import { API } from "./sessionApi";
const MAX_IMPORT_FILE_BYTES = 256 * 1024;

type DraftSummary = {
  id: string; title: string; subject: string; topic: string; status: string;
  provider: string; model: string; createdAt: string; updatedAt: string;
  audienceScope?: "ALL" | "COLLEGE" | "BRANCH" | "STUDENTS"; targetCollegeCode?: string | null; targetCollegeName?: string | null; targetBranchCode?: string | null; targetBranchName?: string | null; targetStudentIdsJson?: string | null;
};
type LessonVersionSummary = { id: string; version: number; status: string; createdAt: string; verifiedAt?: string | null; publishedAt?: string | null; manifestSha256?: string | null; isActive: boolean };
type DraftRecord = DraftSummary & {
  sourceTitle: string; sourceText: string; scriptJson: string; storyboardJson: string;
};
type LessonCaption = { startMs: number; endMs: number; text: string };
type LessonInteraction = { type: "single_choice" | "multiple_choice" | "true_false" | "ordering" | "predict_next_state" | "trace" | "parameter_change" | "matching"; prompt: string; options: string[]; correctOptionIndices: number[]; explanation: string; matchingPrompts?: string[]; parameterControl?: { name: string; min: number; max: number; step: number; initialValue: number; targetValue: number; tolerance?: number; unit?: string }; traceControl?: { variables: string[]; initialState: string[]; expectedState: string[] }; hint?: string; allowRetry?: boolean; maxAttempts?: number; };
type Scene = {
  sceneType: string; title: string; narration: string; onScreenText: string;
  durationMs: number; timeline?: TimelineAction[]; captions?: LessonCaption[]; interaction?: LessonInteraction;
  visual?: { label?: string; items?: string[]; connections?: {from:string;to:string;label?:string}[]; equation?:string; steps?:string[] };
};
type TimelineDraft = { action: TimelineAction["action"]; atMs: number; targetIndex: number; durationMs: number; easing: NonNullable<TimelineAction["easing"]>; value: number; secondary: number; scale: number; shape: MorphShape };
const DEFAULT_TIMELINE_DRAFT: TimelineDraft = { action: "reveal_step", atMs: 500, targetIndex: 0, durationMs: 600, easing: "ease_in_out", value: 1.25, secondary: 0, scale: 1, shape: "pill" };
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(API + path, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...init.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as {error?:string}).error || "Lesson Studio request failed.");
  return body as T;
}

export default function AdminLessonStudio({ onDirty }: { onDirty?: (dirty: boolean) => void } = {}) {
  const importFileRef = useRef<HTMLInputElement>(null);
  const immutableBackupRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [libraryLoading, setLibraryLoading] = useState(true);
  const visibleDrafts = drafts.filter(d => (!statusFilter || d.status === statusFilter) &&
    [d.title, d.subject, d.topic].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const [versions, setVersions] = useState<LessonVersionSummary[]>([]);
  const [showAssetBrowser, setShowAssetBrowser] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("DRAFT");
  const [title, setTitle] = useState("");
  const [audienceScope, setAudienceScope] = useState<"ALL" | "COLLEGE" | "BRANCH" | "STUDENTS">("ALL");
  const [targetStudentIds, setTargetStudentIds] = useState("");
  const [targetCollegeCode, setTargetCollegeCode] = useState("");
  const [targetCollegeName, setTargetCollegeName] = useState("");
  const [targetBranchCode, setTargetBranchCode] = useState("");
  const [targetBranchName, setTargetBranchName] = useState("");
  const [scriptText, setScriptText] = useState("");
  const [storyboardText, setStoryboardText] = useState("");
  const [saved, setSaved] = useState("");
  const snapshot = JSON.stringify([title, scriptText, storyboardText, audienceScope, targetCollegeCode,
    targetCollegeName, targetBranchCode, targetBranchName, targetStudentIds]);
  const dirty = !!selectedId && selectedStatus === "DRAFT" && saved !== snapshot;
  const editor = useRef<HTMLElement>(null);
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  function discardAllowed() {
    return !dirty || window.confirm("Discard unsaved changes to this lesson?");
  }
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const [canUndoStoryboard, setCanUndoStoryboard] = useState(false);
  const [canRedoStoryboard, setCanRedoStoryboard] = useState(false);
  const storyboardUndoRef = useRef<string[]>([]);
  const storyboardRedoRef = useRef<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [timelineDrafts, setTimelineDrafts] = useState<Record<number, TimelineDraft>>({});
  const [copiedTimelineAction, setCopiedTimelineAction] = useState<TimelineAction | null>(null);

  function commitStoryboardText(next: string) {
    if (next === storyboardText) return;
    storyboardUndoRef.current = [...storyboardUndoRef.current.slice(-79), storyboardText];
    storyboardRedoRef.current = [];
    setCanUndoStoryboard(true);
    setCanRedoStoryboard(false);
    setStoryboardText(next);
  }

  function resetStoryboardHistory(next: string) {
    storyboardUndoRef.current = [];
    storyboardRedoRef.current = [];
    setCanUndoStoryboard(false);
    setCanRedoStoryboard(false);
    setStoryboardText(next);
  }

  function undoStoryboardChange() {
    const previous = storyboardUndoRef.current.pop();
    if (previous === undefined) return;
    storyboardRedoRef.current = [...storyboardRedoRef.current.slice(-79), storyboardText];
    setCanUndoStoryboard(storyboardUndoRef.current.length > 0);
    setCanRedoStoryboard(true);
    setStoryboardText(previous);
  }

  function redoStoryboardChange() {
    const next = storyboardRedoRef.current.pop();
    if (next === undefined) return;
    storyboardUndoRef.current = [...storyboardUndoRef.current.slice(-79), storyboardText];
    setCanUndoStoryboard(true);
    setCanRedoStoryboard(storyboardRedoRef.current.length > 0);
    setStoryboardText(next);
  }

  async function refreshDrafts() {
    const result = await request<{drafts:DraftSummary[]}>("/admin/lesson-drafts");
    setDrafts(result.drafts || []);
  }

  async function refreshVersions(id: string) {
    const result = await request<{ versions: LessonVersionSummary[] }>(`/admin/lesson-drafts/${encodeURIComponent(id)}/versions`);
    setVersions(result.versions || []);
  }

  async function openDraft(id: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<{draft:DraftRecord}>(`/admin/lesson-drafts/${encodeURIComponent(id)}`);
      const draft = result.draft;
      const script = JSON.stringify(JSON.parse(draft.scriptJson), null, 2);
      const storyboard = JSON.stringify(JSON.parse(draft.storyboardJson), null, 2);
      let students = "";
      try {
        const ids = JSON.parse(draft.targetStudentIdsJson ?? "[]");
        if (Array.isArray(ids)) students = ids.join(", ");
      } catch { /* Older drafts may have no audience. */ }
      setSaved(JSON.stringify([draft.title, script, storyboard, draft.audienceScope ?? "ALL",
        draft.targetCollegeCode ?? "", draft.targetCollegeName ?? "", draft.targetBranchCode ?? "",
        draft.targetBranchName ?? "", students]));
      // Timeline composer values are transient and indexed by scene position.
      // Never carry them into another draft.
      setTimelineDrafts({});
      setSelectedId(draft.id); setSelectedStatus(draft.status); setTitle(draft.title);
      setVersions([]);
      setAudienceScope(draft.audienceScope ?? "ALL");
      setTargetCollegeCode(draft.targetCollegeCode ?? ""); setTargetCollegeName(draft.targetCollegeName ?? "");
      setTargetBranchCode(draft.targetBranchCode ?? ""); setTargetBranchName(draft.targetBranchName ?? "");
      setTargetStudentIds(students);
      setScriptText(script);
      resetStoryboardHistory(storyboard);
      requestAnimationFrame(() => editor.current?.focus());
      await refreshVersions(draft.id).catch(e => setError((e as Error).message));
      setNotice(`Opened draft · ${draft.provider} / ${draft.model}`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    let active = true;
    void request<{drafts:DraftSummary[]}>("/admin/lesson-drafts").then(result => { if (active) setDrafts(result.drafts || []); }).catch(e => { if (active) setError((e as Error).message); }).finally(() => { if (active) setLibraryLoading(false); });
    return () => { active = false; };
  }, []);

  async function createStarterDraft() {
    setError(""); setNotice(""); setBusy(true);
    const starterPackage = {
      title: "New lesson · edit me",
      subject: "Computer Science",
      topic: "New topic",
      fileName: "arctester-starter-lesson.json",
      script: {
        title: "New lesson · edit me",
        learningObjectives: ["Explain the core concept", "Work through a simple example"],
        sections: [
          { heading: "Core idea", explanation: "Replace this text with a clear explanation of the concept.", example: "Add a practical example that makes the idea concrete.", teacherCue: "" },
          { heading: "Worked example", explanation: "Break the example into small, understandable steps.", example: "Show the expected result and why it is correct.", teacherCue: "" },
        ],
        keyTakeaways: ["Summarise the first important idea", "Summarise the second important idea"],
        groundingNotes: [],
      },
      storyboard: { scenes: [
        { sceneType: "title_card", title: "Introduce the concept", narration: "Introduce the topic and explain what the learner will understand.", onScreenText: "Your lesson title", durationMs: 3000, visual: {} },
        { sceneType: "step_sequence", title: "Explain with steps", narration: "Walk through the idea one step at a time.", onScreenText: "Step-by-step example", durationMs: 6000, visual: { steps: ["First step", "Second step"] } },
        { sceneType: "checkpoint", title: "Knowledge check", narration: "Answer this question to check your understanding.", onScreenText: "Quick check", durationMs: 5000, visual: {}, interaction: { type: "single_choice", prompt: "Which statement best describes the concept you just learned?", options: ["The first key idea", "An unrelated idea"], correctOptionIndices: [0], explanation: "Replace this explanation with the reason the first option is correct.", hint: "Review the core idea from the previous scene.", allowRetry: true, maxAttempts: 3 } },
      ] },
    };
    try {
      const result = await request<{draft:DraftRecord}>("/admin/lesson-drafts/import", { method: "POST", body: JSON.stringify(starterPackage) });
      await refreshDrafts();
      await openDraft(result.draft.id);
      setNotice("Starter lesson created. Replace the sample content, build the scenes visually, then save and publish when reviewed.");
    } catch (e) {
      setError((e as Error).message || "Could not create a starter lesson.");
    } finally {
      setBusy(false);
    }
  }

  async function importLessonPackage(file: File) {
    setError(""); setNotice("");
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setError("The lesson package is too large. Choose a JSON file under 256 KB.");
      if (importFileRef.current) importFileRef.current.value = "";
      return;
    }
    setBusy(true);
    try {
      const packageText = await file.text();
      const packageData = JSON.parse(packageText) as unknown;
      const result = await request<{draft:DraftRecord}>("/admin/lesson-drafts/import", {
        method: "POST",
        body: JSON.stringify({ ...(packageData as Record<string, unknown>), fileName: file.name }),
      });
      await refreshDrafts();
      await openDraft(result.draft.id);
      setNotice("Imported " + file.name + " as an unpublished draft. Review it and publish when ready.");
    } catch (e) {
      setError((e as Error).message || "Could not import the lesson package.");
    } finally {
      setBusy(false);
      if (importFileRef.current) importFileRef.current.value = "";
    }
  }

  const parsedStoryboard = useMemo(() => {
    try {
      const value = JSON.parse(storyboardText) as { scenes?: Scene[] };
      if (!Array.isArray(value.scenes)) return { scenes: [] as Scene[], error: "Storyboard JSON must contain a scenes array." };
      return { scenes: value.scenes, error: "" };
    } catch {
      return { scenes: [] as Scene[], error: storyboardText.trim() ? "Storyboard JSON is not valid JSON yet." : "" };
    }
  }, [storyboardText]);
  const authoringIssues = useMemo(() => validateLessonForPublishing(parsedStoryboard.scenes), [parsedStoryboard.scenes]);
  const authoringErrors = authoringIssues.filter(issue => issue.severity === "error");
  const authoringWarnings = authoringIssues.filter(issue => issue.severity === "warning");

  function updateScene(index: number, patch: Partial<Scene>) {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      const scene = value.scenes[index];
      if (!scene) return;
      value.scenes[index] = { ...scene, ...patch };
      commitStoryboardText(JSON.stringify(value, null, 2));
    } catch { /* Keep invalid JSON visible in the raw editor until corrected. */ }
  }

  function updateSceneList(operation: (scenes: Scene[]) => Scene[]): boolean {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      value.scenes = operation(value.scenes);
      commitStoryboardText(JSON.stringify(value, null, 2));
      // Scene indexes may have changed (add/duplicate/reorder/delete), so reset
      // the per-index cue composer instead of applying stale values to another scene.
      setTimelineDrafts({});
      setError("");
      return true;
    } catch (e) {
      setError((e as Error).message || "Could not update lesson scenes.");
      return false;
    }
  }

  function addScene() {
    const updated = updateSceneList(scenes => addLessonScene(scenes, {
      sceneType: "diagram", title: "New visual scene", narration: "Explain the key idea in this scene.",
      onScreenText: "New concept", durationMs: 5000, visual: { label: "Concept", items: ["Main idea"] },
    } as Scene));
    if (updated) setNotice("New visual scene added before the final checkpoint. Review it and save the draft.");
  }

  function duplicateScene(index: number) {
    const updated = updateSceneList(scenes => duplicateLessonScene(scenes, index));
    if (updated) setNotice("Scene duplicated. Edit its content and animation independently, then save the draft.");
  }

  function moveScene(index: number, direction: -1 | 1) {
    const updated = updateSceneList(scenes => moveLessonScene(scenes, index, direction));
    if (updated) setNotice("Scene order updated. The final checkpoint remains pinned.");
  }

  function deleteScene(index: number) {
    if (!window.confirm("Delete this scene from the unpublished lesson draft?")) return;
    const updated = updateSceneList(scenes => removeLessonScene(scenes, index));
    if (updated) setNotice("Scene removed. Save the draft to persist the change.");
  }

  function updateSceneCaptions(index: number, captions: LessonCaption[]) {
    updateScene(index, { captions: [...captions].sort((a, b) => a.startMs - b.startMs) });
  }

  function addSceneCaption(index: number) {
    const scene = parsedStoryboard.scenes[index];
    if (!scene) return;
    const captions = scene.captions ?? [];
    const startMs = captions.length ? captions[captions.length - 1].endMs : 0;
    const endMs = Math.min(scene.durationMs, startMs + 2000);
    if (endMs <= startMs) return;
    updateSceneCaptions(index, [...captions, { startMs, endMs, text: "New caption" }]);
  }

  function updateSceneVisual(index: number, patch: Partial<NonNullable<Scene["visual"]>>) {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      const scene = value.scenes[index];
      if (!scene) return;
      value.scenes[index] = { ...scene, visual: { ...scene.visual, ...patch } };
      commitStoryboardText(JSON.stringify(value, null, 2));
    } catch { /* Keep invalid JSON visible in the raw editor until corrected. */ }
  }

  function updateSceneInteraction(index: number, patch: Partial<LessonInteraction>) {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      const scene = value.scenes[index];
      if (!scene || scene.sceneType !== "checkpoint") return;
      const current: LessonInteraction = scene.interaction ?? { type: "single_choice", prompt: "", options: ["", ""], correctOptionIndices: [0], explanation: "", hint: "", allowRetry: true, maxAttempts: 3 };
      value.scenes[index] = { ...scene, interaction: { ...current, ...patch } };
      commitStoryboardText(JSON.stringify(value, null, 2)); setError("");
    } catch { setError("Storyboard JSON must be valid before editing checkpoint interactions."); }
  }
  function addSceneInteraction(index: number) { updateSceneInteraction(index, {}); setNotice("Checkpoint interaction added. Complete its fields, then save the draft."); }
  function setSceneInteractionType(index: number, type: LessonInteraction["type"]) {
    const current = parsedStoryboard.scenes[index]?.interaction ?? { type: "single_choice" as const, prompt: "", options: ["Option A", "Option B"], correctOptionIndices: [0], explanation: "" };
    const options = type === "true_false" ? ["True", "False"] : current.options.length >= 2 ? current.options : ["Option A", "Option B"];
    const patch: Partial<LessonInteraction> = {
      type,
      options,
      correctOptionIndices: type === "ordering" || type === "matching" ? options.map((_, optionIndex) => optionIndex) : [0],
      matchingPrompts: undefined,
      parameterControl: undefined,
      traceControl: undefined,
    };
    if (type === "matching") {
      patch.matchingPrompts = current.matchingPrompts?.length === options.length
        ? current.matchingPrompts
        : options.map((_, optionIndex) => "Prompt " + (optionIndex + 1));
    }
    if (type === "parameter_change") {
      patch.parameterControl = current.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5, tolerance: 0, unit: "" };
    }
    if (type === "trace") {
      patch.traceControl = current.traceControl ?? { variables: ["x"], initialState: ["0"], expectedState: ["1"] };
    }
    updateSceneInteraction(index, patch);
  }

  function removeSceneInteraction(index: number) {
    try { const value = JSON.parse(storyboardText) as { scenes: Scene[] }; if (!value.scenes[index]) return; delete value.scenes[index].interaction; commitStoryboardText(JSON.stringify(value, null, 2)); setNotice("Checkpoint interaction removed. Save the draft to persist the change."); }
    catch { setError("Storyboard JSON must be valid before editing checkpoint interactions."); }
  }

  function updateTimelineDraft(index: number, patch: Partial<TimelineDraft>) {
    setTimelineDrafts(current => ({ ...current, [index]: { ...(current[index] ?? DEFAULT_TIMELINE_DRAFT), ...patch } }));
  }

  function addTimelineAction(sceneIndex: number) {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      const scene = value.scenes[sceneIndex];
      if (!scene) return;
      const draft = timelineDrafts[sceneIndex] ?? DEFAULT_TIMELINE_DRAFT;
      const action: TimelineAction = {
        atMs: draft.atMs, action: draft.action, durationMs: draft.durationMs, easing: draft.easing,
        ...(draft.action === "emphasize_text" || draft.action === "camera_transform" ? {} : { targetIndex: draft.targetIndex }),
        ...(draft.action === "move_item" ? { x: draft.value, y: draft.secondary } : {}),
        ...(draft.action === "scale_item" ? { scale: draft.value } : {}),
        ...(draft.action === "rotate_item" ? { rotationDeg: draft.value } : {}),
        ...(draft.action === "fade_item" ? { opacity: draft.value } : {}),
        ...(draft.action === "camera_transform" ? { x: draft.value, y: draft.secondary, scale: draft.scale } : {}),
        ...(draft.action === "morph_item" ? { shape: draft.shape } : {}),
      };
      const candidate = [...(scene.timeline ?? []), action].sort((a, b) => a.atMs - b.atMs);
      scene.timeline = candidate;
      commitStoryboardText(JSON.stringify(value, null, 2));
      setNotice("Animation cue added to Scene " + (sceneIndex + 1) + ". Save the draft to persist it.");
      setError("");
    } catch {
      setError("Storyboard JSON must be valid before adding an animation cue.");
    }
  }

  function updateTimelineAction(sceneIndex: number, actionIndex: number, patch: Partial<TimelineAction>) {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      const scene = value.scenes[sceneIndex];
      const current = scene?.timeline?.[actionIndex];
      if (!scene?.timeline || !current) return;
      scene.timeline[actionIndex] = { ...current, ...patch };
      commitStoryboardText(JSON.stringify(value, null, 2));
      setNotice("Animation cue updated. Save the draft to persist the change.");
      setError("");
    } catch { setError("Storyboard JSON must be valid before editing animation cues."); }
  }

  function moveTimelineAction(sceneIndex: number, actionIndex: number, offset: -1 | 1) {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      const timeline = value.scenes[sceneIndex]?.timeline;
      const nextIndex = actionIndex + offset;
      if (!timeline || nextIndex < 0 || nextIndex >= timeline.length) return;
      [timeline[actionIndex], timeline[nextIndex]] = [timeline[nextIndex], timeline[actionIndex]];
      commitStoryboardText(JSON.stringify(value, null, 2));
      setNotice("Animation cue order updated. Save the draft to persist the change.");
    } catch { setError("Storyboard JSON must be valid before reordering animation cues."); }
  }
  function copyTimelineAction(sceneIndex: number, actionIndex: number) {
    const action = parsedStoryboard.scenes[sceneIndex]?.timeline?.[actionIndex];
    if (!action) return;
    setCopiedTimelineAction({ ...action });
    setNotice("Animation cue copied. Choose Paste cue in any scene to reuse it.");
  }

  function pasteTimelineAction(sceneIndex: number) {
    if (!copiedTimelineAction) return;
    const scene = parsedStoryboard.scenes[sceneIndex];
    if (!scene) return;
    const targetCount = (copiedTimelineAction.action === "reveal_step" || copiedTimelineAction.action === "highlight_step")
      ? scene.visual?.steps?.length ?? 0
      : copiedTimelineAction.action === "reveal_connection" || copiedTimelineAction.action === "highlight_connection"
        ? scene.visual?.connections?.length ?? 0
        : scene.visual?.items?.length ?? 0;
    if (copiedTimelineAction.targetIndex !== undefined && targetCount === 0) {
      setError((copiedTimelineAction.action === "reveal_step" || copiedTimelineAction.action === "highlight_step")
        ? "Add at least one step to this scene before pasting this cue."
        : copiedTimelineAction.action === "reveal_connection" || copiedTimelineAction.action === "highlight_connection"
          ? "Add at least one diagram connection to this scene before pasting this cue."
          : "Add at least one diagram item to this scene before pasting this cue.");
      return;
    }
    const pasted: TimelineAction = {
      ...copiedTimelineAction,
      atMs: Math.min(Math.max(0, copiedTimelineAction.atMs), Math.max(0, (scene.durationMs || 1) - 1)),
      ...(copiedTimelineAction.targetIndex !== undefined
        ? { targetIndex: Math.min(copiedTimelineAction.targetIndex, targetCount - 1) }
        : {}),
    };
    updateScene(sceneIndex, { timeline: [...(scene.timeline ?? []), pasted].sort((a, b) => a.atMs - b.atMs) });
    setNotice("Animation cue pasted into Scene " + (sceneIndex + 1) + ". Review its target and timing, then save the draft.");
    setError("");
  }

  function removeTimelineAction(sceneIndex: number, actionIndex: number) {
    try {
      const value = JSON.parse(storyboardText) as { scenes: Scene[] };
      const scene = value.scenes[sceneIndex];
      if (!scene?.timeline) return;
      scene.timeline = scene.timeline.filter((_, index) => index !== actionIndex);
      commitStoryboardText(JSON.stringify(value, null, 2));
      setNotice("Animation cue removed. Save the draft to persist the change.");
    } catch {
      setError("Storyboard JSON must be valid before editing animation cues.");
    }
  }

  async function uploadSceneAudio(sceneIndex: number, file: File) {
    if (!selectedId || selectedStatus !== "DRAFT") return;
    if (!["audio/wav", "audio/mpeg", "audio/ogg"].includes(file.type)) {
      setError("Choose a WAV, MP3, or OGG narration file.");
      return;
    }
    if (file.size < 44 || file.size > 12 * 1024 * 1024) {
      setError("Narration audio must be between 44 bytes and 12 MB.");
      return;
    }

    let script: unknown, storyboard: unknown;
    try { script = JSON.parse(scriptText); } catch { setError("Script editor contains invalid JSON."); return; }
    if ((script as {title?: string} | null)?.title !== title.trim()) {
      setError("The script title and lesson title must match. Edit the lesson title to update both.");
      return;
    }
    try { storyboard = JSON.parse(storyboardText); } catch { setError("Storyboard JSON must be valid before uploading narration."); return; }
    const studentIdParts = targetStudentIds.split(/[,\s]+/).filter(Boolean);
    const selectedStudentIds = studentIdParts.map(Number);
    if (audienceScope === "STUDENTS" && (!selectedStudentIds.length || selectedStudentIds.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(selectedStudentIds).size !== selectedStudentIds.length)) {
      setError("Enter unique positive student account IDs, separated by commas.");
      return;
    }

    setBusy(true); setError(""); setNotice("");
    try {
      // Persist the exact narration text before upload: the API binds audio to its narration hash.
      await request(`/admin/lesson-drafts/${encodeURIComponent(selectedId)}`, {
        method: "PATCH",
        body: JSON.stringify({ title: title.trim(), script, storyboard, audienceScope, targetCollegeCode, targetCollegeName, targetBranchCode, targetBranchName, targetStudentIds: selectedStudentIds }),
      });
      setSaved(snapshot);
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === "string" ? reader.result : "";
          const separator = result.indexOf(",");
          if (separator < 0) reject(new Error("Could not read the selected narration file."));
          else resolve(result.slice(separator + 1));
        };
        reader.onerror = () => reject(new Error("Could not read the selected narration file."));
        reader.readAsDataURL(file);
      });
      await request(`/admin/lesson-drafts/${encodeURIComponent(selectedId)}/scenes/${sceneIndex}/audio`, {
        method: "POST",
        body: JSON.stringify({ base64, mimeType: file.type, voice: "unknown", model: "unknown" }),
      });
      await refreshDrafts();
      setNotice(`Narration uploaded for Scene ${sceneIndex + 1}. It will be included in the next immutable package while this scene's narration text remains unchanged.`);
    } catch (e) {
      setError((e as Error).message || "Could not upload scene narration.");
    } finally {
      setBusy(false);
    }
  }

  function renameLesson(value: string) {
    setTitle(value);
    // A package must round-trip through the importer with matching titles.
    setScriptText(previous => {
      try {
        const script = JSON.parse(previous);
        if (!script || typeof script !== "object" || Array.isArray(script)) return previous;
        return JSON.stringify({ ...script, title: value.trim() }, null, 2);
      } catch { return previous; }
    });
  }

  async function exportLessonPackage() {
    if (!selectedId) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<{ lessonPackage: Record<string, unknown> }>(
        `/admin/lesson-drafts/${encodeURIComponent(selectedId)}/export`,
      );
      const blob = new Blob([JSON.stringify(result.lessonPackage, null, 2)], { type: "application/json;charset=utf-8" });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const safeTitle = (title || "lesson").normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "lesson";
      anchor.href = objectUrl;
      anchor.download = safeTitle + ".lesson.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      setNotice("Lesson package exported. The JSON file can be imported as a new unpublished draft.");
    } catch (e) {
      setError((e as Error).message || "Could not export the lesson package.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!selectedId || selectedStatus !== "DRAFT") return;
    setError(""); setNotice("");
    let script: unknown, storyboard: unknown;
    try { script = JSON.parse(scriptText); } catch { setError("Script editor contains invalid JSON."); return; }
    if ((script as {title?: string} | null)?.title !== title.trim()) {
      setError("The script title and lesson title must match. Edit the lesson title to update both.");
      return;
    }
    try { storyboard = JSON.parse(storyboardText); } catch { setError("Storyboard editor contains invalid JSON."); return; }
    const studentIdParts = targetStudentIds.split(/[,\s]+/).filter(Boolean);
    const selectedStudentIds = studentIdParts.map(Number);
    if (audienceScope === "STUDENTS" && (!selectedStudentIds.length || selectedStudentIds.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(selectedStudentIds).size !== selectedStudentIds.length)) { setError("Enter unique positive student account IDs, separated by commas."); return; }
    setBusy(true);
    try {
      await request(`/admin/lesson-drafts/${encodeURIComponent(selectedId)}`, {
        method: "PATCH", body: JSON.stringify({ title: title.trim(), script, storyboard, audienceScope, targetCollegeCode, targetCollegeName, targetBranchCode, targetBranchName, targetStudentIds: selectedStudentIds }),
      });
      setSaved(snapshot);
      setNotice("Draft saved and validated by the server. It is still unpublished.");
      await refreshDrafts().catch(() => setError("Draft saved. Refresh the library to see the latest details."));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function publishDraft() {
    if (!selectedId || selectedStatus !== "DRAFT") return;
    if (dirty) { setError("Save your edits before publishing."); return; }
    if (parsedStoryboard.error || authoringErrors.length) {
      setError("Fix the lesson validation errors before publishing.");
      return;
    }
    if (!window.confirm("Publish this reviewed lesson? Students will be able to see it immediately.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<{version:{version:number;versionId:string;sceneCount:number;uploadedObjectCount:number;reusedObjectCount:number}}>("/admin/lesson-drafts/" + encodeURIComponent(selectedId) + "/package/publish", { method: "POST", body: "{}" });
      setSelectedStatus("PUBLISHED");
      await Promise.all([refreshDrafts(), refreshVersions(selectedId)])
        .catch(() => setError("Published successfully. Refresh the library to see the new version."));
      setNotice("Published immutable lesson version " + result.version.version + " (" + result.version.sceneCount + " scenes). " + result.version.uploadedObjectCount + " objects uploaded, " + result.version.reusedObjectCount + " reused. Students can now load this verified version.");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function exportPublishedVersion(version: LessonVersionSummary) {
    if (!selectedId || version.status !== "READY") return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<Record<string, unknown>>(
        `/admin/lesson-drafts/${encodeURIComponent(selectedId)}/versions/${encodeURIComponent(version.id)}/export`,
      );
      const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json;charset=utf-8" });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const safeTitle = (title || "lesson").normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "lesson";
      anchor.href = objectUrl;
      anchor.download = safeTitle + "-v" + version.version + ".arctester-package.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      setNotice(`Verified immutable version ${version.version} exported with its scene and media objects.`);
    } catch (e) { setError((e as Error).message || "Could not export this published version."); }
    finally { setBusy(false); }
  }

  async function importImmutableBackup(file: File) {
    if (!selectedId) return;
    if (file.size > 36 * 1024 * 1024) {
      setError("The immutable backup file exceeds the 36 MB upload limit.");
      if (immutableBackupRef.current) immutableBackupRef.current.value = "";
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const backup = JSON.parse(await file.text()) as unknown;
      const result = await request<{ importedVersion: { version: number; sceneCount: number; assetCount: number } }>(
        `/admin/lesson-drafts/${encodeURIComponent(selectedId)}/package/import`,
        { method: "POST", body: JSON.stringify(backup) },
      );
      setSelectedStatus("PUBLISHED");
      await refreshDrafts();
      await refreshVersions(selectedId);
      setNotice(`Imported as new immutable version ${result.importedVersion.version} (${result.importedVersion.sceneCount} scenes, ${result.importedVersion.assetCount} media assets). It is now active; previous versions remain unchanged.`);
    } catch (e) { setError((e as Error).message || "Could not import the immutable lesson backup."); }
    finally { setBusy(false); if (immutableBackupRef.current) immutableBackupRef.current.value = ""; }
  }

  async function rollbackPublishedVersion(version: LessonVersionSummary) {
    if (!selectedId || version.isActive || version.status !== "READY") return;
    if (!window.confirm(`Restore published version ${version.version}? Students will receive this version as the active lesson.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<{ activeVersion: { version: number } }>(`/admin/lesson-drafts/${encodeURIComponent(selectedId)}/package/rollback`, {
        method: "POST", body: JSON.stringify({ versionId: version.id }),
      });
      await refreshVersions(selectedId);
      await refreshDrafts();
      setNotice(`Version ${result.activeVersion.version} is now active. Previous versions remain unchanged.`);
    } catch (e) { setError((e as Error).message || "Could not restore this lesson version."); }
    finally { setBusy(false); }
  }

  async function deleteDraft() {
    if (!selectedId || selectedStatus !== "DRAFT" || !window.confirm("Delete this unpublished lesson draft? This cannot be undone.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await request(`/admin/lesson-drafts/${encodeURIComponent(selectedId)}`, { method: "DELETE" });
      setDrafts(old => old.filter(item => item.id !== selectedId));
      setSelectedId(""); setSelectedStatus("DRAFT"); setTitle(""); setScriptText(""); resetStoryboardHistory("");
      setNotice("Draft deleted.");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="stack admin-lesson-studio">
    <div className="admin-page-title"><div><p className="eyebrow">LESSON CONTENT WORKSHOP</p><h1>Lesson Studio</h1><p>Build visual lessons with animated scenes, timed captions, narration, checkpoints, and versioned publishing.</p></div><div className="row wrap"><button className="button button-secondary" type="button" aria-expanded={showAssetBrowser} aria-controls="lesson-asset-browser-panel" onClick={() => setShowAssetBrowser(value => !value)}>{showAssetBrowser ? "Hide asset library" : "Browse published assets"}</button><button className="ghost" disabled={busy} onClick={() => void refreshDrafts().catch(e => setError((e as Error).message))}>Refresh drafts</button></div></div>
    {error && <div className="admin-alert error" role="alert">{error}</div>}
    {notice && <div className="admin-alert success" role="status">{notice}</div>}
    {showAssetBrowser && <div id="lesson-asset-browser-panel"><AdminLessonAssetBrowser /></div>}
    <details className="studio-help"><summary>How to build and publish a lesson</summary>
    <section className="lesson-studio-feature-grid" aria-label="Lesson Studio capabilities">
      <article className="lesson-studio-feature"><span>01 · AUTHOR</span><h3>Visual scene builder</h3><p>Add, duplicate, reorder, and edit scenes with a live preview. Keep the final checkpoint in place.</p></article>
      <article className="lesson-studio-feature"><span>02 · ANIMATE</span><h3>Timeline & motion</h3><p>Preview keyframes, item motion, shape morphs, diagram connections, step reveals, and camera pan/zoom.</p></article>
      <article className="lesson-studio-feature"><span>03 · NARRATE</span><h3>Audio & captions</h3><p>Upload per-scene narration, inspect the waveform, and place timed captions against the scene clock.</p></article>
      <article className="lesson-studio-feature"><span>04 · PUBLISH</span><h3>Checkpoints & assets</h3><p>Configure learning interactions, review reusable published assets, and publish immutable lesson versions.</p></article>
    </section>
    </details>
    <div className="admin-two-col lesson-studio-layout">
      <section className="admin-panel">
        <div className="admin-panel-head"><div><p className="eyebrow">STEP 1 · IMPORT</p><h2>Prepared lesson package</h2></div></div>
        <p className="muted">Start with a ready-to-edit lesson or import a prepared package. Then build scenes, preview motion, add checkpoints and narration, and publish a verified version. Lessons are rendered dynamically—not prerecorded videos.</p>
        <label>Import finished lesson package (.json)<input ref={importFileRef} aria-label="Import finished lesson package" type="file" accept=".json,application/json" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file && discardAllowed()) void importLessonPackage(file); else e.target.value = ""; }}/></label>
        <p className="muted">The package is saved as an unpublished draft. Review the script and storyboard, then publish it explicitly. Max 256 KB.</p>
        <div className="row wrap"><button type="button" className="primary" disabled={busy} onClick={() => { if (discardAllowed()) void createStarterDraft(); }}>Create starter lesson</button><small className="muted">No JSON file needed · opens the visual editor</small></div><p className="muted">Advanced import format: docs/STATIC_LESSON_IMPORT_FORMAT.md</p>
      </section>
      <section className="admin-panel">
        <div className="admin-panel-head"><div><p className="eyebrow">DRAFT LIBRARY</p><h2>Saved drafts ({drafts.length})</h2></div></div>
        <div className="studio-search">
          <input type="search" aria-label="Search saved lessons" placeholder="Title, subject or topic" value={search} onChange={e => setSearch(e.target.value)} />
          <select aria-label="Lesson status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option><option value="DRAFT">Drafts</option><option value="PUBLISHED">Published</option>
          </select>
        </div>
        {libraryLoading ? <p role="status">Loading lessons…</p> : !drafts.length && error ? <p>Could not load lessons. Use Refresh drafts to retry.</p> :
          !drafts.length ? <p className="muted">No drafts yet. Import a prepared lesson package to create the first draft.</p> :
          !visibleDrafts.length ? <p>No matching lessons. <button className="ghost" onClick={() => {setSearch(""); setStatusFilter("");}}>Clear search</button></p> :
          <div className="stack studio-results">{visibleDrafts.map(draft => <article className="study-material-admin-card" key={draft.id}>
            <div className="study-material-admin-main"><div><strong>{draft.title}</strong><p className="muted">{draft.subject} · {draft.topic}</p><small>{new Date(draft.updatedAt).toLocaleString()}</small></div><span className="status status-pending">{draft.status}</span></div>
            <button className="button button-secondary" disabled={busy} onClick={() => { if (discardAllowed()) void openDraft(draft.id); }}>Open draft</button>
          </article>)}</div>}
      </section>
    </div>
    {selectedId && <section ref={editor} tabIndex={-1} className="admin-panel lesson-editor-panel">
      <div className="studio-summary">
        <strong>{title}</strong>
        <span>{parsedStoryboard.scenes.length} scenes · {parsedStoryboard.scenes.filter(s => s.interaction).length} checkpoints · {Math.round(parsedStoryboard.scenes.reduce((sum, s) => sum + (Number(s.durationMs) || 0), 0) / 1000)}s</span>
        {dirty && <strong aria-live="polite">Unsaved changes · Save before publishing</strong>}
        <select aria-label="Jump to scene" value="" onChange={e => document.getElementById(e.target.value)?.focus()}>
          <option value="">Jump to scene…</option>
          {parsedStoryboard.scenes.map((scene, i) => <option key={i} value={"studio-scene-" + i}>{i + 1}. {scene.title}</option>)}
        </select>
      </div>
      <div className="admin-panel-head"><div><p className="eyebrow">STEP 2 · REVIEW & PUBLISH</p><h2>Review lesson draft</h2><p>Edits are schema-validated by the API. Scene JSON is data only—not code.</p><span className="status status-pending">{selectedStatus}</span></div><div className="row wrap"><button className="button button-secondary" type="button" disabled={busy || dirty} title={dirty ? "Save changes before exporting" : undefined} onClick={() => void exportLessonPackage()}>Export lesson package</button>{selectedStatus === "DRAFT" ? <><button className="primary" disabled={busy || !title.trim()} onClick={() => void saveDraft()}>Save draft</button><button className="button button-secondary" disabled={busy || dirty || !!parsedStoryboard.error || authoringErrors.length > 0 || !parsedStoryboard.scenes.length} onClick={() => void publishDraft()}>Publish lesson</button><button className="button button-danger" disabled={busy} onClick={() => void deleteDraft()}>Delete draft</button></> : <strong className="status status-used">Published · Student visible</strong>}</div></div>
      {versions.length > 0 && <section className="admin-panel" aria-label="Published lesson version history">
        <div className="admin-panel-head"><div><p className="eyebrow">VERSION CONTROL</p><h3>Published version history</h3><p className="muted">Restore a verified version or import a portable backup as a new immutable version.</p></div><div className="row wrap"><input ref={immutableBackupRef} aria-label="Import immutable lesson backup" type="file" accept=".arctester-package.json,.json,application/json" hidden disabled={busy} onChange={event => { const file = event.target.files?.[0]; if (file) void importImmutableBackup(file); }}/><button className="button button-secondary" type="button" disabled={busy} onClick={() => immutableBackupRef.current?.click()}>Import complete version</button><button className="ghost" type="button" disabled={busy} onClick={() => void refreshVersions(selectedId).catch(e => setError((e as Error).message))}>Refresh versions</button></div></div>
        <div className="stack">{versions.map(version => <article className="study-material-admin-card" key={version.id}>
          <div className="study-material-admin-main"><div><strong>Version {version.version}</strong><p className="muted">{version.status} · Created {new Date(version.createdAt).toLocaleString()}</p><small>{version.manifestSha256 ? `SHA-256 ${version.manifestSha256.slice(0, 16)}…` : "No manifest checksum recorded"}</small></div><span className={version.isActive ? "status status-used" : "status status-pending"}>{version.isActive ? "ACTIVE" : version.status}</span></div>
          {version.status === "READY" && <div className="row wrap"><button className="button button-secondary" type="button" disabled={busy} onClick={() => void exportPublishedVersion(version)}>Export complete version</button>{!version.isActive && <button className="button button-secondary" type="button" disabled={busy} onClick={() => void rollbackPublishedVersion(version)}>Restore this version</button>}</div>}
        </article>)}</div>
      </section>}
      <section className="notice lesson-authoring-preflight" aria-label="Lesson publishing validation">
        <div className="row wrap" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <strong>Publishing preflight</strong>
          <span className={authoringErrors.length ? "status status-pending" : "status status-used"}>{authoringErrors.length ? `${authoringErrors.length} errors` : "No blocking errors"}</span>
        </div>
        <p className="muted">{parsedStoryboard.error || `${parsedStoryboard.scenes.length} scenes checked · ${authoringWarnings.length} warnings`}</p>
        {authoringErrors.length || authoringWarnings.length ? <ul>
          {authoringErrors.map((issue, index) => <li className="error" key={`error-${index}`}>{issue.message}</li>)}
          {authoringWarnings.map((issue, index) => <li className="muted" key={`warning-${index}`}>{issue.message}</li>)}
        </ul> : <p role="status">Scene content, captions and checkpoint structure passed the local preflight. The API still performs authoritative validation when saving and publishing.</p>}
      </section>
      <fieldset disabled={busy || selectedStatus !== "DRAFT"} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <label>Lesson title<input value={title} onChange={e => renameLesson(e.target.value)}/></label>
      <label>Content audience<select aria-label="Lesson audience scope" value={audienceScope} onChange={e => setAudienceScope(e.target.value as typeof audienceScope)}><option value="ALL">All students</option><option value="COLLEGE">One college</option><option value="BRANCH">One diploma branch</option><option value="STUDENTS">Selected students</option></select></label>
      {(audienceScope === "COLLEGE" || audienceScope === "BRANCH") && <div className="admin-two-col audience-target-fields">
        <label>College name<input value={targetCollegeName} onChange={e => setTargetCollegeName(e.target.value)} placeholder="Institution name"/></label>
        <label>College code<input value={targetCollegeCode} onChange={e => setTargetCollegeCode(e.target.value)} placeholder="Institute code"/></label>
        {audienceScope === "BRANCH" && <>
          <label>Diploma branch<input list="arctester-lesson-branches" value={targetBranchName} onChange={e => setTargetBranchName(e.target.value)} placeholder="Search or enter branch"/></label>
          <label>Branch code<input value={targetBranchCode} onChange={e => setTargetBranchCode(e.target.value)} placeholder="Branch code"/></label>
          <datalist id="arctester-lesson-branches">{AP_DIPLOMA_BRANCHES.map(item => <option key={item.code} value={item.name}>{item.code}</option>)}</datalist>
        </>}
        <small className="muted">College targets require a name or code. Branch targets require a branch name or code. College is optional for branch-wide content.</small>
      </div>}
      {audienceScope === "STUDENTS" && <label>Selected student accounts<AdminStudentPicker value={targetStudentIds} onChange={setTargetStudentIds}/></label>}
      <details className="lesson-advanced-json">
        <summary>Advanced JSON editors · optional</summary>
        <p className="muted">Use the visual scene controls below for normal editing. Raw JSON is available here for advanced edits and package debugging.</p>
        <div className="admin-two-col lesson-editors">
          <label>Teaching script JSON<textarea className="import-editor lesson-json-editor" rows={22} spellCheck={false} value={scriptText} onChange={e => setScriptText(e.target.value)}/></label>
          <div className="lesson-storyboard-history" role="group" aria-label="Storyboard edit history"><span className="muted">Storyboard history</span><div><button type="button" className="button button-secondary" aria-label="Undo storyboard change" disabled={!canUndoStoryboard || busy || selectedStatus !== "DRAFT"} onClick={undoStoryboardChange}>Undo</button><button type="button" className="button button-secondary" aria-label="Redo storyboard change" disabled={!canRedoStoryboard || busy || selectedStatus !== "DRAFT"} onClick={redoStoryboardChange}>Redo</button></div></div><label>Storyboard JSON<textarea className="import-editor lesson-json-editor" rows={22} spellCheck={false} value={storyboardText} onChange={e => commitStoryboardText(e.target.value)}/></label>
        </div>
      </details>
      <div className="lesson-preview">
        <div className="admin-panel-head"><div><p className="eyebrow">LIVE STORYBOARD PREVIEW</p><h3>{parsedStoryboard.scenes.length} scenes</h3></div><span className="muted">{Math.round(parsedStoryboard.scenes.reduce((sum, scene) => sum + (Number(scene.durationMs) || 0), 0) / 1000)} sec total</span></div>
        {parsedStoryboard.error && <p className="error" role="alert">{parsedStoryboard.error}</p>}
        {!parsedStoryboard.scenes.length ? <p className="muted">Add valid storyboard JSON to preview scenes.</p> : <>
          <div className="row wrap lesson-scene-toolbar">
            <button type="button" className="button button-secondary" disabled={busy || selectedStatus !== "DRAFT" || parsedStoryboard.scenes.length >= 24} onClick={addScene}>Add scene</button>
            <small className="muted">3–24 scenes · final checkpoint is protected</small>
          </div>
          <div className="lesson-scene-grid">{parsedStoryboard.scenes.map((scene, index) => <article id={"studio-scene-" + index} tabIndex={-1} className="lesson-scene-card" key={index}>
            <div className="lesson-scene-top"><span className="status status-pending">Scene {index + 1}</span><small>{Math.max(0, Math.round((Number(scene.durationMs) || 0) / 1000))}s · {scene.sceneType}</small></div>
            <div className="row wrap lesson-scene-actions">
              <button type="button" className="button button-secondary" aria-label={`Duplicate Scene ${index + 1}`} disabled={busy || selectedStatus !== "DRAFT" || parsedStoryboard.scenes.length >= 24} onClick={() => duplicateScene(index)}>Duplicate</button>
              <button type="button" className="button button-secondary" aria-label={`Move Scene ${index + 1} earlier`} disabled={busy || selectedStatus !== "DRAFT" || index === 0 || index === parsedStoryboard.scenes.length - 1} onClick={() => moveScene(index, -1)}>Move earlier</button>
              <button type="button" className="button button-secondary" aria-label={`Move Scene ${index + 1} later`} disabled={busy || selectedStatus !== "DRAFT" || index >= parsedStoryboard.scenes.length - 2} onClick={() => moveScene(index, 1)}>Move later</button>
              <button type="button" className="button button-danger" aria-label={`Delete Scene ${index + 1}`} disabled={busy || selectedStatus !== "DRAFT" || parsedStoryboard.scenes.length <= 3 || index === parsedStoryboard.scenes.length - 1 || ((scene.sceneType === "diagram" || scene.sceneType === "step_sequence") && parsedStoryboard.scenes.filter(item => item.sceneType === "diagram" || item.sceneType === "step_sequence").length <= 1)} onClick={() => deleteScene(index)}>Delete</button>
            </div>
            <label>Scene title<input aria-label={`Scene ${index + 1} title`} value={scene.title || ""} onChange={e => updateScene(index, { title: e.target.value })}/></label>
            <label>Scene type<select aria-label={`Scene ${index + 1} type`} value={scene.sceneType} onChange={e => updateScene(index, { sceneType: e.target.value })}><option value="title_card">Title card</option><option value="text_reveal">Text reveal</option><option value="diagram">Diagram</option><option value="equation">Equation</option><option value="step_sequence">Step sequence</option><option value="checkpoint">Checkpoint</option></select></label>
            <label>On-screen text<input aria-label={`Scene ${index + 1} on-screen text`} value={scene.onScreenText || ""} onChange={e => updateScene(index, { onScreenText: e.target.value })}/></label>
            <label>Narration<textarea aria-label={`Scene ${index + 1} narration`} rows={4} value={scene.narration || ""} onChange={e => updateScene(index, { narration: e.target.value })}/></label>
            <label>Duration (ms)<input aria-label={`Scene ${index + 1} duration`} type="number" min={2500} max={45000} step={500} value={scene.durationMs || 2500} onChange={e => updateScene(index, { durationMs: Number(e.target.value) })}/></label>
            <LessonAnimationPreview scene={scene} sceneNumber={index + 1} onTimelineChange={timeline => updateScene(index, { timeline })}/>
            {scene.sceneType === "checkpoint" && <section className="lesson-timeline-editor" aria-label={"Scene " + (index + 1) + " checkpoint interaction editor"}>
              <div className="lesson-scene-top"><strong>Checkpoint interaction</strong><small>{scene.interaction ? "Configured" : "Not configured"}</small></div>
              {!scene.interaction ? <button type="button" className="button button-secondary" disabled={busy || selectedStatus !== "DRAFT"} onClick={() => addSceneInteraction(index)}>Add checkpoint interaction</button> : <>
                <label>Question type<select aria-label={"Scene " + (index + 1) + " interaction type"} value={scene.interaction.type} onChange={e => setSceneInteractionType(index, e.target.value as LessonInteraction["type"])}><option value="single_choice">Single choice</option><option value="multiple_choice">Multiple choice</option><option value="true_false">True / false</option><option value="ordering">Order the steps</option><option value="predict_next_state">Predict the next state</option><option value="matching">Match the pairs</option><option value="parameter_change">Change a numeric value</option><option value="trace">Trace program state</option></select></label>
                <label>Question / prompt<input aria-label={"Scene " + (index + 1) + " interaction prompt"} value={scene.interaction.prompt} onChange={e => updateSceneInteraction(index, { prompt: e.target.value })}/></label>
                {scene.interaction.type === "matching" ? <>
                  <label>Matching prompts (one per line)<textarea aria-label={"Scene " + (index + 1) + " matching prompts"} rows={3} value={(scene.interaction.matchingPrompts ?? []).join("\n")} onChange={e => { const matchingPrompts = e.target.value.split(/\r?\n/).map(value => value.trim()).filter(Boolean); updateSceneInteraction(index, { matchingPrompts, correctOptionIndices: matchingPrompts.map((_, promptIndex) => promptIndex) }); }}/></label>
                  <label>Right-side options (one per line)<textarea aria-label={"Scene " + (index + 1) + " interaction options"} rows={3} value={scene.interaction.options.join("\n")} onChange={e => { const options = e.target.value.split(/\r?\n/).map(option => option.trim()).filter(Boolean); updateSceneInteraction(index, { options, matchingPrompts: options.map((_, optionIndex) => scene.interaction!.matchingPrompts?.[optionIndex] ?? ("Prompt " + (optionIndex + 1))), correctOptionIndices: options.map((_, optionIndex) => optionIndex) }); }}/></label>
                  <label>Matching answer indexes in prompt order<input aria-label={"Scene " + (index + 1) + " correct option indexes"} value={scene.interaction.correctOptionIndices.join(", ")} onChange={e => updateSceneInteraction(index, { correctOptionIndices: e.target.value.split(",").map(value => Number(value.trim())).filter(Number.isInteger) })}/></label>
                </> : scene.interaction.type === "parameter_change" ? <>
                  <div className="admin-two-col">
                    <label>Parameter name<input aria-label={"Scene " + (index + 1) + " parameter name"} value={scene.interaction.parameterControl?.name ?? "Value"} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), name: e.target.value } })}/></label>
                    <label>Unit (optional)<input aria-label={"Scene " + (index + 1) + " parameter unit"} value={scene.interaction.parameterControl?.unit ?? ""} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), unit: e.target.value } })}/></label>
                    <label>Minimum<input aria-label={"Scene " + (index + 1) + " parameter minimum"} type="number" value={scene.interaction.parameterControl?.min ?? 0} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), min: Number(e.target.value) } })}/></label>
                    <label>Maximum<input aria-label={"Scene " + (index + 1) + " parameter maximum"} type="number" value={scene.interaction.parameterControl?.max ?? 10} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), max: Number(e.target.value) } })}/></label>
                    <label>Step<input aria-label={"Scene " + (index + 1) + " parameter step"} type="number" min="0.000001" step="any" value={scene.interaction.parameterControl?.step ?? 1} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), step: Number(e.target.value) } })}/></label>
                    <label>Initial value<input aria-label={"Scene " + (index + 1) + " parameter initial value"} type="number" step="any" value={scene.interaction.parameterControl?.initialValue ?? 2} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), initialValue: Number(e.target.value) } })}/></label>
                    <label>Correct target value<input aria-label={"Scene " + (index + 1) + " parameter target value"} type="number" step="any" value={scene.interaction.parameterControl?.targetValue ?? 5} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), targetValue: Number(e.target.value) } })}/></label>
                    <label>Tolerance<input aria-label={"Scene " + (index + 1) + " parameter tolerance"} type="number" min="0" step="any" value={scene.interaction.parameterControl?.tolerance ?? 0} onChange={e => updateSceneInteraction(index, { parameterControl: { ...(scene.interaction!.parameterControl ?? { name: "Value", min: 0, max: 10, step: 1, initialValue: 2, targetValue: 5 }), tolerance: Number(e.target.value) } })}/></label>
                  </div>
                  <small className="muted">Set a valid range and a target that differs from the initial value and aligns with the step size.</small>
                </> : scene.interaction.type === "trace" ? <>
                  <label>Trace variables (comma-separated)<input aria-label={"Scene " + (index + 1) + " trace variables"} value={(scene.interaction.traceControl?.variables ?? ["x"]).join(", ")} onChange={e => { const variables = e.target.value.split(",").map(value => value.trim()).filter(Boolean); const current = scene.interaction!.traceControl ?? { variables: ["x"], initialState: ["0"], expectedState: ["1"] }; updateSceneInteraction(index, { traceControl: { ...current, variables, initialState: variables.map((_, i) => current.initialState[i] ?? ""), expectedState: variables.map((_, i) => current.expectedState[i] ?? "") } }); }}/></label>
                  <label>Initial state (one value per line)<textarea aria-label={"Scene " + (index + 1) + " trace initial state"} rows={2} value={(scene.interaction.traceControl?.initialState ?? ["0"]).join("\n")} onChange={e => { const current = scene.interaction!.traceControl ?? { variables: ["x"], initialState: ["0"], expectedState: ["1"] }; const values = e.target.value.split(/\r?\n/); updateSceneInteraction(index, { traceControl: { ...current, initialState: current.variables.map((_, i) => values[i] ?? "") } }); }}/></label>
                  <label>Expected final state (one value per line)<textarea aria-label={"Scene " + (index + 1) + " trace expected state"} rows={2} value={(scene.interaction.traceControl?.expectedState ?? ["1"]).join("\n")} onChange={e => { const current = scene.interaction!.traceControl ?? { variables: ["x"], initialState: ["0"], expectedState: ["1"] }; const values = e.target.value.split(/\r?\n/); updateSceneInteraction(index, { traceControl: { ...current, expectedState: current.variables.map((_, i) => values[i] ?? "") } }); }}/></label>
                </> : <>
                  <label>Answer options (one per line)<textarea aria-label={"Scene " + (index + 1) + " interaction options"} rows={4} value={scene.interaction.options.join("\n")} onChange={e => { const options = e.target.value.split(/\r?\n/).map(option => option.trim()).filter(Boolean); const correctOptionIndices = scene.interaction!.type === "ordering" ? options.map((_, optionIndex) => optionIndex) : scene.interaction!.correctOptionIndices.filter(optionIndex => optionIndex < options.length); updateSceneInteraction(index, { options, correctOptionIndices }); }}/></label>
                  <label>Correct option indexes (0-based, comma-separated)<input aria-label={"Scene " + (index + 1) + " correct option indexes"} value={scene.interaction.correctOptionIndices.join(", ")} onChange={e => updateSceneInteraction(index, { correctOptionIndices: e.target.value.split(",").map(value => Number(value.trim())).filter(Number.isInteger) })}/></label>
                </>}
                <label>Explanation<textarea aria-label={"Scene " + (index + 1) + " interaction explanation"} rows={3} value={scene.interaction.explanation} onChange={e => updateSceneInteraction(index, { explanation: e.target.value })}/></label>
                <label>Hint (optional)<input aria-label={"Scene " + (index + 1) + " interaction hint"} value={scene.interaction.hint ?? ""} onChange={e => updateSceneInteraction(index, { hint: e.target.value })}/></label>
                <div className="admin-two-col"><label>Maximum attempts<input aria-label={"Scene " + (index + 1) + " maximum attempts"} type="number" min={1} max={10} value={scene.interaction.maxAttempts ?? 3} onChange={e => updateSceneInteraction(index, { maxAttempts: Number(e.target.value) })}/></label><label><input aria-label={"Scene " + (index + 1) + " allow retry"} type="checkbox" checked={scene.interaction.allowRetry !== false} onChange={e => updateSceneInteraction(index, { allowRetry: e.target.checked })}/> Allow retry</label></div>
                <button type="button" className="button button-danger" disabled={busy || selectedStatus !== "DRAFT"} onClick={() => removeSceneInteraction(index)}>Remove checkpoint interaction</button>
              </>}
              <small className="muted">Answer indexes are zero-based. These answers are visible in the learning package; do not use this for secure graded exams.</small>
            </section>}
            <section className="lesson-timeline-editor" aria-label={`Scene ${index + 1} timed captions`}>
              <div className="lesson-scene-top"><strong>Timed captions</strong><small>{scene.captions?.length ?? 0} cues · milliseconds</small></div>
              {(scene.captions ?? []).map((caption, captionIndex) => <div className="lesson-timeline-cue" key={captionIndex}>
                <div className="lesson-timeline-cue-fields">
                  <label>Start (ms)<input aria-label={`Scene ${index + 1} caption ${captionIndex + 1} start`} type="number" min={0} max={Math.max(0, scene.durationMs - 1)} value={caption.startMs} onChange={e => updateSceneCaptions(index, (scene.captions ?? []).map((item, itemIndex) => itemIndex === captionIndex ? { ...item, startMs: Number(e.target.value) } : item))}/></label>
                  <label>End (ms)<input aria-label={`Scene ${index + 1} caption ${captionIndex + 1} end`} type="number" min={1} max={scene.durationMs} value={caption.endMs} onChange={e => updateSceneCaptions(index, (scene.captions ?? []).map((item, itemIndex) => itemIndex === captionIndex ? { ...item, endMs: Number(e.target.value) } : item))}/></label>
                  <label>Caption text<input aria-label={`Scene ${index + 1} caption ${captionIndex + 1} text`} maxLength={300} value={caption.text} onChange={e => updateSceneCaptions(index, (scene.captions ?? []).map((item, itemIndex) => itemIndex === captionIndex ? { ...item, text: e.target.value } : item))}/></label>
                  <button type="button" className="button button-danger" aria-label={`Remove Scene ${index + 1} caption ${captionIndex + 1}`} disabled={busy || selectedStatus !== "DRAFT"} onClick={() => updateSceneCaptions(index, (scene.captions ?? []).filter((_, itemIndex) => itemIndex !== captionIndex))}>Remove</button>
                </div>
              </div>)}
              <button type="button" className="button button-secondary" aria-label={`Add Scene ${index + 1} caption`} disabled={busy || selectedStatus !== "DRAFT" || (scene.captions?.length ?? 0) >= 100} onClick={() => addSceneCaption(index)}>Add caption cue</button>
              <small className="muted">Captions appear only during their time range and follow the narration/animation clock. Cues must be ordered and must not overlap.</small>
            </section>
            <label className="lesson-audio-upload">Upload narration for Scene {index + 1} (WAV, MP3, or OGG · max 12 MB)
              <input aria-label={`Upload narration for Scene ${index + 1}`} type="file" accept="audio/wav,audio/mpeg,audio/ogg" disabled={busy || selectedStatus !== "DRAFT"} onChange={event => {
                const file = event.target.files?.[0];
                if (file) void uploadSceneAudio(index, file);
                event.currentTarget.value = "";
              }}/>
            </label>
            <small className="muted">The current draft is saved before upload so the audio checksum is linked to the exact narration text.</small>
            <LessonAudioWaveform sceneDurationMs={scene.durationMs} captions={scene.captions ?? []} />
            <div className="lesson-timeline-editor">
              <div className="lesson-scene-top"><strong>Animation timeline</strong><small>{scene.timeline?.length ?? 0} cues</small></div>
              <div className="admin-two-col">
                <label>Animation action<select aria-label={`Scene ${index + 1} animation action`} value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action} onChange={e => updateTimelineDraft(index, { action: e.target.value as TimelineAction["action"] })}>
                  <option value="reveal_item">Reveal diagram item</option><option value="highlight_item">Highlight diagram item</option><option value="reveal_step">Reveal step</option><option value="highlight_step">Highlight step</option><option value="reveal_connection">Reveal diagram connection</option><option value="highlight_connection">Highlight diagram connection</option><option value="emphasize_text">Emphasize on-screen text</option><option value="move_item">Move diagram item</option><option value="scale_item">Scale diagram item</option><option value="rotate_item">Rotate diagram item</option><option value="fade_item">Fade diagram item</option><option value="morph_item">Morph diagram item shape</option><option value="pulse_item">Pulse diagram item</option><option value="camera_transform">Pan / zoom camera</option>
                </select></label>
                <label>Start time (ms)<input aria-label={`Scene ${index + 1} cue start`} type="number" min={0} max={Math.max(0, (scene.durationMs || 2500) - 1)} value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).atMs} onChange={e => updateTimelineDraft(index, { atMs: Number(e.target.value) })}/></label>
                {!["emphasize_text","camera_transform"].includes((timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action) && <label>Target index (0-based)<input aria-label={`Scene ${index + 1} cue target`} type="number" min={0} max={11} value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).targetIndex} onChange={e => updateTimelineDraft(index, { targetIndex: Number(e.target.value) })}/></label>}
                <label>Duration (ms)<input aria-label={`Scene ${index + 1} cue duration`} type="number" min={100} max={10000} step={100} value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).durationMs} onChange={e => updateTimelineDraft(index, { durationMs: Number(e.target.value) })}/></label>
                <label>Motion easing<select aria-label={`Scene ${index + 1} cue easing`} value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).easing} onChange={e => updateTimelineDraft(index, { easing: e.target.value as TimelineDraft["easing"] })}><option value="linear">Linear</option><option value="ease_in">Ease in</option><option value="ease_out">Ease out</option><option value="ease_in_out">Ease in and out</option></select></label>
                {["move_item","scale_item","rotate_item","fade_item","camera_transform"].includes((timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action) && <label>{(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action === "move_item" ? "X offset (px)" : (timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action === "camera_transform" ? "Camera X offset (px)" : (timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action === "scale_item" ? "Scale" : (timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action === "rotate_item" ? "Rotation (degrees)" : "Opacity (0–1)"}<input aria-label={`Scene ${index + 1} cue value`} type="number" step="0.1" value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).value} onChange={e => updateTimelineDraft(index, { value: Number(e.target.value) })}/></label>}
                {["move_item","camera_transform"].includes((timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action) && <label>Y offset (px)<input aria-label={`Scene ${index + 1} cue secondary value`} type="number" step="1" value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).secondary} onChange={e => updateTimelineDraft(index, { secondary: Number(e.target.value) })}/></label>}
                {(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action === "morph_item" && <label>Target shape<select aria-label={`Scene ${index + 1} morph target shape`} value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).shape} onChange={e => updateTimelineDraft(index, { shape: e.target.value as MorphShape })}><option value="square">Square</option><option value="rounded">Rounded</option><option value="pill">Pill</option></select></label>}
                {(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).action === "camera_transform" && <label>Camera zoom (0.5–3×)<input aria-label={"Scene " + (index + 1) + " camera zoom"} type="number" min={0.5} max={3} step="0.1" value={(timelineDrafts[index] ?? DEFAULT_TIMELINE_DRAFT).scale} onChange={e => updateTimelineDraft(index, { scale: Number(e.target.value) })}/></label>}
              </div>
              <button type="button" className="button button-secondary" aria-label={`Add Scene ${index + 1} animation cue`} disabled={busy || selectedStatus !== "DRAFT"} onClick={() => addTimelineAction(index)}>Add animation cue</button>
              <button type="button" className="button button-secondary" aria-label={`Paste cue into Scene ${index + 1}`} disabled={busy || selectedStatus !== "DRAFT" || !copiedTimelineAction || (copiedTimelineAction.targetIndex !== undefined && ((copiedTimelineAction.action === "reveal_step" || copiedTimelineAction.action === "highlight_step") ? !(scene.visual?.steps?.length) : copiedTimelineAction.action === "reveal_connection" || copiedTimelineAction.action === "highlight_connection" ? !(scene.visual?.connections?.length) : !(scene.visual?.items?.length)))} onClick={() => pasteTimelineAction(index)}>Paste cue</button>
              {scene.timeline?.length ? <ol className="lesson-timeline-list">{scene.timeline.map((action, actionIndex) => <li key={actionIndex} className="lesson-timeline-cue">
                <strong>Cue {actionIndex + 1} · {action.action}</strong>
                <div className="lesson-timeline-cue-fields">
                  <label>Start (ms)<input aria-label={"Scene " + (index + 1) + " cue " + (actionIndex + 1) + " start"} type="number" min={0} max={Math.max(0, scene.durationMs - 1)} value={action.atMs} onChange={e => updateTimelineAction(index, actionIndex, { atMs: Number(e.target.value) })}/></label>
                  <label>Duration (ms)<input aria-label={"Scene " + (index + 1) + " cue " + (actionIndex + 1) + " duration"} type="number" min={100} max={10000} step={100} value={action.durationMs ?? 600} onChange={e => updateTimelineAction(index, actionIndex, { durationMs: Number(e.target.value) })}/></label>
                  <label>Easing<select aria-label={"Scene " + (index + 1) + " cue " + (actionIndex + 1) + " easing"} value={action.easing ?? "linear"} onChange={e => updateTimelineAction(index, actionIndex, { easing: e.target.value as TimelineAction["easing"] })}><option value="linear">Linear</option><option value="ease_in">Ease in</option><option value="ease_out">Ease out</option><option value="ease_in_out">Ease in and out</option></select></label>
                  {action.targetIndex !== undefined && <label>Target<input aria-label={"Scene " + (index + 1) + " cue " + (actionIndex + 1) + " target"} type="number" min={0} max={11} value={action.targetIndex} onChange={e => updateTimelineAction(index, actionIndex, { targetIndex: Number(e.target.value) })}/></label>}
                  {action.action === "move_item" && <><label>X offset<input type="number" value={action.x ?? 0} onChange={e => updateTimelineAction(index, actionIndex, { x: Number(e.target.value) })}/></label><label>Y offset<input type="number" value={action.y ?? 0} onChange={e => updateTimelineAction(index, actionIndex, { y: Number(e.target.value) })}/></label></>}
                  {action.action === "scale_item" && <label>Scale<input type="number" min={0.1} max={4} step={0.1} value={action.scale ?? 1} onChange={e => updateTimelineAction(index, actionIndex, { scale: Number(e.target.value) })}/></label>}
                  {action.action === "rotate_item" && <label>Rotation<input type="number" min={-360} max={360} value={action.rotationDeg ?? 0} onChange={e => updateTimelineAction(index, actionIndex, { rotationDeg: Number(e.target.value) })}/></label>}
                  {action.action === "fade_item" && <label>Opacity<input type="number" min={0} max={1} step={0.1} value={action.opacity ?? 1} onChange={e => updateTimelineAction(index, actionIndex, { opacity: Number(e.target.value) })}/></label>}
                  {action.action === "morph_item" && <label>Target shape<select aria-label={"Scene " + (index + 1) + " cue " + (actionIndex + 1) + " morph shape"} value={action.shape ?? "pill"} onChange={e => updateTimelineAction(index, actionIndex, { shape: e.target.value as MorphShape })}><option value="square">Square</option><option value="rounded">Rounded</option><option value="pill">Pill</option></select></label>}
                  {action.action === "camera_transform" && <><label>Camera X<input type="number" min={-500} max={500} value={action.x ?? 0} onChange={e => updateTimelineAction(index, actionIndex, { x: Number(e.target.value) })}/></label><label>Camera Y<input type="number" min={-500} max={500} value={action.y ?? 0} onChange={e => updateTimelineAction(index, actionIndex, { y: Number(e.target.value) })}/></label><label>Camera zoom<input type="number" min={0.5} max={3} step={0.1} value={action.scale ?? 1} onChange={e => updateTimelineAction(index, actionIndex, { scale: Number(e.target.value) })}/></label></>}
                </div>
                <div className="lesson-timeline-cue-actions">
                  <button type="button" className="button button-secondary" aria-label={"Copy Scene " + (index + 1) + " cue " + (actionIndex + 1)} disabled={busy || selectedStatus !== "DRAFT"} onClick={() => copyTimelineAction(index, actionIndex)}>Copy cue</button>
                  <button type="button" className="button button-secondary" aria-label={"Move Scene " + (index + 1) + " cue " + (actionIndex + 1) + " earlier"} disabled={busy || selectedStatus !== "DRAFT" || actionIndex === 0} onClick={() => moveTimelineAction(index, actionIndex, -1)}>Move earlier</button>
                  <button type="button" className="button button-secondary" aria-label={"Move Scene " + (index + 1) + " cue " + (actionIndex + 1) + " later"} disabled={busy || selectedStatus !== "DRAFT" || actionIndex === (scene.timeline?.length ?? 0) - 1} onClick={() => moveTimelineAction(index, actionIndex, 1)}>Move later</button>
                  <button type="button" className="button button-danger" aria-label={"Remove Scene " + (index + 1) + " cue " + (actionIndex + 1)} disabled={busy || selectedStatus !== "DRAFT"} onClick={() => removeTimelineAction(index, actionIndex)}>Remove</button>
                </div>
              </li>)}</ol> : <p className="muted">No animation cues yet. Add cues to make this scene animate from its JSON timeline.</p>}
              {diagnoseSceneTimeline(scene).map((issue, issueIndex) => <p className="error" role="status" key={issueIndex}>{issue}</p>)}
            </div>
            <label>Diagram items (separate with |)<input aria-label={`Scene ${index + 1} diagram items`} value={scene.visual?.items?.join(" | ") || ""} onChange={e => updateSceneVisual(index, { items: e.target.value.split("|").map(x => x.trim()).filter(Boolean) })}/></label>
            <label>Equation<input aria-label={`Scene ${index + 1} equation`} value={scene.visual?.equation || ""} onChange={e => updateSceneVisual(index, { equation: e.target.value })}/></label>
            <label>Steps (one per line)<textarea aria-label={`Scene ${index + 1} steps`} rows={3} value={scene.visual?.steps?.join("\n") || ""} onChange={e => updateSceneVisual(index, { steps: e.target.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean) })}/></label>
          </article>)}</div>
        </>}
      </div>
      </fieldset>
      <div className="studio-footer">
        <button type="button" className="ghost" onClick={() => editor.current?.focus()}>Back to lesson controls ↑</button>
        {dirty && <button type="button" disabled={busy || !title.trim()} className="primary" onClick={() => void saveDraft()}>Save changes</button>}
      </div>
    </section>}
  </div>;
}
