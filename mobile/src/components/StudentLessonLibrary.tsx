import React, { useEffect, useMemo, useRef, useState } from "react";
import { searchLessons } from "../studyCatalog";
import { ActivityIndicator, Alert, ScrollView, Animated, Easing, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { getLocalValue, setLocalValue } from "../localSettings";
import { resumeLessonIndex, canAdvanceLessonScene, clampSceneIndex, clampSceneTime, formatLessonTime, getElapsedBeforeScene, getLessonDurationMs, getLessonNarrationPath, getLessonPositionAtTime, getLessonPositionRespectingCheckpoints, getActiveLessonCaption, getNarrationTimelineMs, getNextLessonPlaybackRate, getSceneAnimationState, shouldUseNarrationClock, type PublishedLesson } from "../lessonPlayer";
import { mobilePalette, radius, spacing, typeScale } from "../design/tokens";

export type PublishedLessonSummary = {
  id: string; title: string; subject: string; topic: string; updatedAt: string; recommendation?: string;
  package: { versionId: string; version: number; schemaVersion: number; manifestSha256: string } | null;
};
type Props = {
  onOpen?: () => void;
  darkMode: boolean;
  reduceMotion: boolean;
  userId: number;
  apiBaseUrl: string;
  authToken: string | null;
  loadLessons: () => Promise<PublishedLessonSummary[]>;
  loadLesson: (summary: PublishedLessonSummary) => Promise<PublishedLesson>;
  downloadLesson: (summary: PublishedLessonSummary) => Promise<void>;
  listDownloadedLessons: () => Promise<string[]>;
  removeDownloadedLesson: (summary: PublishedLessonSummary) => Promise<void>;
};

const progressKey = (userId: number, lessonId: string, version = "legacy") => `arctester-generated-lesson-progress:${userId}:${lessonId}:${version}`;

export default function StudentLessonLibrary({ onOpen, darkMode, reduceMotion, userId, apiBaseUrl, authToken, loadLessons, loadLesson, downloadLesson, listDownloadedLessons, removeDownloadedLesson }: Props) {
  const [lessons, setLessons] = useState<PublishedLessonSummary[]>([]);
  const [activeLesson, setActiveLesson] = useState<PublishedLesson | null>(null);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [openingLessonId, setOpeningLessonId] = useState("");
  const [downloadingLessonId, setDownloadingLessonId] = useState("");
  const [downloadedLessonIds, setDownloadedLessonIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const subjects = useMemo(() => Array.from(new Set(lessons.map(item => item.subject))).sort(), [lessons]);
  const filtered = useMemo(() => searchLessons(lessons, query, subject, offline, downloadedLessonIds),
    [lessons, query, subject, offline, downloadedLessonIds]);
  const [limit, setLimit] = useState(12);
  useEffect(() => setLimit(12), [query, subject, offline]);
  const resetFilters = () => { setQuery(""); setSubject(null); setOffline(false); };
  const [downloadError, setDownloadError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(false);
  const [interactionSelection, setInteractionSelection] = useState<number[]>([]);
  const [parameterInput, setParameterInput] = useState("");
  const [traceStateInputs, setTraceStateInputs] = useState<string[]>([]);
  const [interactionAttempts, setInteractionAttempts] = useState(0);
  const [interactionFeedback, setInteractionFeedback] = useState<{ correct: boolean; canRetry: boolean; hint: string; explanation: string } | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceSceneKey, setVoiceSceneKey] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const [timelineMs, setTimelineMs] = useState(0);
  const [progressTrackWidth, setProgressTrackWidth] = useState(0);
  const [guidance, setGuidance] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submission = useRef(0);
  const voiceRequest = useRef(0);
  const [completedCheckpointIndices, setCompletedCheckpointIndices] = useState<Set<number>>(new Set());
  const pendingSeekRef = useRef<number | null>(null);
  const progressSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const timelineRef = useRef(0);
  const audioPlayer = useAudioPlayer(null, { downloadFirst: true, updateInterval: 100 });
  const audioStatus = useAudioPlayerStatus(audioPlayer);
  const loadLessonsRef = useRef(loadLessons);
  const loadLessonRef = useRef(loadLesson);
  const downloadLessonRef = useRef(downloadLesson);
  const listDownloadedLessonsRef = useRef(listDownloadedLessons);
  const removeDownloadedLessonRef = useRef(removeDownloadedLesson);
  loadLessonsRef.current = loadLessons;
  loadLessonRef.current = loadLesson;
  downloadLessonRef.current = downloadLesson;
  listDownloadedLessonsRef.current = listDownloadedLessons;
  removeDownloadedLessonRef.current = removeDownloadedLesson;
  const palette = darkMode ? mobilePalette.dark : mobilePalette.light;
  const sceneProgress = useRef(new Animated.Value(0)).current;
  const sceneCount = activeLesson?.storyboard.scenes.length ?? 0;
  const safeIndex = clampSceneIndex(sceneIndex, sceneCount);
  const scene = activeLesson?.storyboard.scenes[safeIndex] ?? null;
  const totalDuration = activeLesson ? getLessonDurationMs(activeLesson.storyboard) : 0;
  const elapsed = activeLesson ? getElapsedBeforeScene(activeLesson.storyboard, safeIndex) : 0;
  const audioSceneKey = activeLesson ? `${activeLesson.id}:${safeIndex}` : "";
  const narrationTimelineMs = getNarrationTimelineMs(
    voiceSceneKey === audioSceneKey,
    audioStatus.isLoaded,
    audioStatus.currentTime,
    timelineMs,
    scene?.durationMs ?? 0,
  );
  const animationState = scene ? getSceneAnimationState(scene, narrationTimelineMs, reduceMotion) : null;
  const activeCaption = scene ? getActiveLessonCaption(scene, narrationTimelineMs) : "";
  const lessonProgressPct = totalDuration > 0 ? Math.min(100, Math.max(0, (elapsed + narrationTimelineMs) / totalDuration * 100)) : 0;
  const progressWidth = `${lessonProgressPct}%` as `${number}%`;
  const offlineNarrationReady = !!activeLesson?.offlineCached && !!activeLesson.package?.audioAssets.length && activeLesson.package.audioAssets.every((asset) => !!asset.localUri);

  const refresh = async () => {
    setLoading(true);
    setError("");
    try { setLessons(await loadLessonsRef.current()); }
    catch (cause) { setError((cause as Error).message || "Could not load published lessons."); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    let active = true;
    listDownloadedLessonsRef.current().then((ids) => { if (active) setDownloadedLessonIds(new Set(ids)); }).catch(() => { if (active) setDownloadError("Could not read offline lesson downloads."); });
    setLoading(true);
    setError("");
    loadLessonsRef.current().then((items) => { if (active) setLessons(items); }).catch((cause) => { if (active) setError((cause as Error).message || "Could not load published lessons."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  useEffect(() => {
    voiceRequest.current += 1;
    audioPlayer.pause();
    setVoiceSceneKey("");
    setVoiceError("");
    const pendingSeek = pendingSeekRef.current;
    pendingSeekRef.current = null;
    timelineRef.current = pendingSeek ?? 0;
    setTimelineMs(pendingSeek ?? 0);
    setInteractionSelection([]);
    const parameterControl = activeLesson?.storyboard.scenes[safeIndex]?.interaction?.parameterControl;
    setParameterInput(parameterControl ? String(parameterControl.initialValue) : "");
    const traceControl = activeLesson?.storyboard.scenes[safeIndex]?.interaction?.traceControl;
    setTraceStateInputs(traceControl ? [...traceControl.initialState] : []);
    submission.current += 1;
    setSubmitting(false);
    setInteractionAttempts(0);
    setInteractionFeedback(null);
  }, [activeLesson?.id, activeLesson?.storyboard.scenes, safeIndex, audioPlayer]);

  useEffect(() => {
    sceneProgress.setValue(0);
    if (reduceMotion) {
      sceneProgress.setValue(1);
      return;
    }
    Animated.timing(sceneProgress, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [activeLesson?.id, safeIndex, reduceMotion, sceneProgress]);



  useEffect(() => {
    audioPlayer.setPlaybackRate(playbackRate);
  }, [audioPlayer, playbackRate]);

  useEffect(() => {
    if (!playing || !activeLesson || !scene) return;
    if (shouldUseNarrationClock(voiceSceneKey === audioSceneKey, audioStatus.isLoaded)) return;
    const startedAt = Date.now();
    const startOffset = timelineRef.current;
    const timer = setInterval(() => {
      const nextTime = Math.min(scene.durationMs, startOffset + Date.now() - startedAt);
      timelineRef.current = nextTime;
      setTimelineMs(nextTime);
      if (nextTime >= scene.durationMs) {
        clearInterval(timer);
        setPlaying(false);
        if (!canAdvanceLessonScene(!!scene.interaction, interactionFeedback, completedCheckpointIndices.has(safeIndex))) return;
        if (safeIndex >= sceneCount - 1) setCompleted(true);
        else setSceneIndex((current) => clampSceneIndex(current + 1, sceneCount));
      }
    }, 40);
    return () => clearInterval(timer);
  }, [playing, activeLesson?.id, safeIndex, scene?.durationMs, sceneCount, scene?.interaction, interactionFeedback, completedCheckpointIndices, voiceSceneKey, audioStatus.isLoaded, audioStatus.playing, audioSceneKey]);

  useEffect(() => {
    if (voiceSceneKey !== audioSceneKey || !audioStatus.isLoaded || !Number.isFinite(audioStatus.currentTime)) return;
    const current = Math.min(scene?.durationMs ?? 0, Math.max(0, audioStatus.currentTime * 1000));
    timelineRef.current = current;
    setTimelineMs(current);
  }, [voiceSceneKey, audioSceneKey, audioStatus.isLoaded, audioStatus.currentTime, scene?.durationMs]);

  useEffect(() => {
    if (!activeLesson) return;
    void setLocalValue(progressKey(userId, activeLesson.id, activeLesson.package?.versionId), JSON.stringify({ sceneIndex: safeIndex, completed, checkpoints: [...completedCheckpointIndices] }));
  }, [activeLesson?.id, activeLesson?.package?.versionId, safeIndex, completed, userId, completedCheckpointIndices]);

  useEffect(() => {
    const versionId = activeLesson?.package?.versionId;
    if (!activeLesson || !versionId || !authToken) return;
    const lessonId = activeLesson.id;
    const url = `${apiBaseUrl}/lessons/${encodeURIComponent(lessonId)}/versions/${encodeURIComponent(versionId)}/progress`;
    const payload = JSON.stringify({ sceneIndex: safeIndex });
    progressSyncQueueRef.current = progressSyncQueueRef.current
      .then(async () => {
        const response = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${authToken}`, "content-type": "application/json" }, body: payload });
        if (!response.ok) throw new Error("Lesson progress sync failed.");
      })
      .catch(() => { /* Local progress remains available and will be reconciled on the next open. */ });
  }, [activeLesson?.id, activeLesson?.package?.versionId, safeIndex, authToken, apiBaseUrl]);


  const openLesson = async (summary: PublishedLessonSummary) => {
    setError("");
    setCompleted(false);
    setGuidance("");
    setOpeningLessonId(summary.id);
    try {
      const lesson = await loadLessonRef.current(summary);
      let savedIndex = 0;
      let restoredCheckpointSceneIds: string[] = [];
      try {
        const raw = await getLocalValue(progressKey(userId, lesson.id, lesson.package?.versionId));
        if (raw) {
          const saved = JSON.parse(raw) as { sceneIndex?: unknown; completed?: unknown; checkpoints?: unknown };
          if (Array.isArray(saved.checkpoints)) restoredCheckpointSceneIds = saved.checkpoints.filter(Number.isInteger).map(index => "scene_" + (index + 1));
          if (typeof saved.sceneIndex === "number") savedIndex = clampSceneIndex(saved.sceneIndex, lesson.storyboard.scenes.length);
          setCompleted(saved.completed === true);
        }
      } catch { /* A bad local progress record should not block the lesson. */ }
      if (authToken && lesson.package?.versionId) {
        try {
          const response = await fetch(`${apiBaseUrl}/lessons/${encodeURIComponent(lesson.id)}/versions/${encodeURIComponent(lesson.package.versionId)}/progress`, {
            headers: { authorization: `Bearer ${authToken}` },
          });
          if (response.ok) {
            const remote = await response.json() as { progress?: { currentSceneIndex?: unknown; completedAt?: string | null } | null; guidance?: string; completedCheckpointSceneIds?: unknown };
            if (typeof remote.guidance === "string") setGuidance(remote.guidance);
            if (typeof remote.progress?.currentSceneIndex === "number") {
              const remoteIndex = clampSceneIndex(remote.progress.currentSceneIndex, lesson.storyboard.scenes.length);
              savedIndex = Math.max(savedIndex, remoteIndex);
            }
            if (Array.isArray(remote.completedCheckpointSceneIds)) restoredCheckpointSceneIds = remote.completedCheckpointSceneIds.filter((value): value is string => typeof value === "string");
            setCompleted(Boolean(remote.progress?.completedAt) && lesson.storyboard.scenes.every((item, index) => !item.interaction || restoredCheckpointSceneIds.includes("scene_" + (index + 1))));
          }
        } catch { /* Keep local progress when the server is unavailable or the device is offline. */ }
      }
      const resolved = new Set(restoredCheckpointSceneIds.flatMap((sceneId) => {
        const sceneNumber = Number(sceneId.slice("scene_".length));
        return sceneId.startsWith("scene_") && Number.isInteger(sceneNumber) ? [sceneNumber - 1] : [];
      }).filter((index) => Number.isInteger(index) && index >= 0 && index < lesson.storyboard.scenes.length));
      setCompletedCheckpointIndices(resolved);
      pendingSeekRef.current = null;
      setActiveLesson(lesson);
      onOpen?.();
      setSceneIndex(resumeLessonIndex(lesson.storyboard, savedIndex, resolved));
      setPlaying(false);
    } catch (cause) {
      setError((cause as Error).message || "Could not open this lesson.");
    } finally {
      setOpeningLessonId("");
    }
  };

  const downloadForOffline = async (summary: PublishedLessonSummary) => {
    setDownloadingLessonId(summary.id);
    setDownloadError("");
    try {
      await downloadLessonRef.current(summary);
      setDownloadedLessonIds((current) => new Set([...current, summary.id]));
    } catch (cause) {
      setDownloadError((cause as Error).message || "Could not download this lesson.");
    } finally {
      setDownloadingLessonId("");
    }
  };

  const removeOfflineDownload = async (summary: PublishedLessonSummary) => {
    setDownloadingLessonId(summary.id);
    setDownloadError("");
    try {
      await removeDownloadedLessonRef.current(summary);
      setDownloadedLessonIds((current) => {
        const next = new Set(current);
        next.delete(summary.id);
        return next;
      });
    } catch (cause) {
      setDownloadError((cause as Error).message || "Could not remove this download.");
    } finally {
      setDownloadingLessonId("");
    }
  };

  const closeLesson = () => {
    setPlaying(false);
    setActiveLesson(null);
    setCompleted(false);
  };

  const listenToScene = async () => {
    if (!activeLesson || !scene) {
      setVoiceError("Open a lesson scene before playing narration.");
      return;
    }
    const audioAsset = activeLesson.package?.audioAssets.find((item) => item.sceneId === `scene_${safeIndex + 1}`);
    const localAudioUri = audioAsset?.localUri;
    if (!localAudioUri && activeLesson.offlineCached) {
      setVoiceError("Narration for this scene is not downloaded. Reconnect and download the lesson again.");
      return;
    }
    if (!localAudioUri && !authToken) {
      setVoiceError("Sign in again to stream lesson narration.");
      return;
    }
    const key = `${activeLesson.id}:${safeIndex}`;
    setVoiceError("");
    if (voiceSceneKey === key && audioStatus.isLoaded) {
      if (audioStatus.playing) audioPlayer.pause();
      else {
        audioPlayer.setPlaybackRate(playbackRate);
        if (audioStatus.didJustFinish) audioPlayer.seekTo(0);
        audioPlayer.play();
      }
      return;
    }
    const request = ++voiceRequest.current;
    setVoiceLoading(true);
    try {
      if (localAudioUri) {
        audioPlayer.replace({ uri: localAudioUri });
      } else {
        const audioUrl = `${apiBaseUrl}${getLessonNarrationPath(activeLesson, safeIndex)}`;
        audioPlayer.replace({ uri: audioUrl, headers: { authorization: `Bearer ${authToken}` } });
      }
      audioPlayer.setPlaybackRate(playbackRate);
      setVoiceSceneKey(key);
      if (timelineRef.current > 0 && timelineRef.current < scene.durationMs) {
        await audioPlayer.seekTo(timelineRef.current / 1000);
      }
      if (voiceRequest.current === request) audioPlayer.play();
    } catch (cause) {
      setVoiceError((cause as Error).message || "Could not play lesson narration.");
    } finally {
      setVoiceLoading(false);
    }
  };

  const seekSceneBy = (deltaMs: number) => {
    if (!scene) return;
    const nextTime = clampSceneTime(timelineRef.current + deltaMs, scene.durationMs);
    timelineRef.current = nextTime;
    setTimelineMs(nextTime);
    if (voiceSceneKey === audioSceneKey && audioStatus.isLoaded) audioPlayer.seekTo(nextTime / 1000);
  };

  const seekLessonTo = (requestedTimeMs: number) => {
    if (!activeLesson || totalDuration <= 0) return;
    const position = getLessonPositionRespectingCheckpoints(
      activeLesson.storyboard,
      requestedTimeMs,
      safeIndex,
      completedCheckpointIndices,
    );
    const targetIndex = position.sceneIndex;
    const targetTime = position.sceneTimeMs;
    setPlaying(false);
    audioPlayer.pause();
    setCompleted(false);
    if (targetIndex !== safeIndex) {
      pendingSeekRef.current = targetTime;
      setSceneIndex(targetIndex);
      setVoiceSceneKey("");
    } else {
      const nextTime = clampSceneTime(targetTime, scene?.durationMs ?? 0);
      timelineRef.current = nextTime;
      setTimelineMs(nextTime);
      if (voiceSceneKey === audioSceneKey && audioStatus.isLoaded) audioPlayer.seekTo(nextTime / 1000);
    }
  };

  const submitLessonInteraction = async () => {
    if (submitting || completedCheckpointIndices.has(safeIndex)) return;
    const interaction = scene?.interaction;
    if (!interaction || interactionFeedback?.correct || !activeLesson?.package || !authToken) {
      setError("Connect to the internet and sign in to submit this checkpoint.");
      return;
    }
    const body: { requestId: string; selectedOptionIndices?: number[]; submittedValue?: number; submittedState?: string[] } = {
      requestId: "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
        const random = Math.floor(Math.random() * 16);
        return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
      }),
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
      const response = await fetch(
        `${apiBaseUrl}/lessons/${encodeURIComponent(activeLesson.id)}/versions/${encodeURIComponent(activeLesson.package.versionId)}/checkpoints/scene_${safeIndex + 1}/attempts`,
        { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${authToken}` }, body: JSON.stringify(body) },
      );
      const result = await response.json().catch(() => ({})) as { error?: string; correct?: boolean; canRetry?: boolean; attemptNumber?: number; explanation?: string; guidance?: string };
      if (!response.ok || typeof result.correct !== "boolean" || typeof result.canRetry !== "boolean" || typeof result.attemptNumber !== "number") {
        throw new Error(result.error || "Could not submit this checkpoint.");
      }
      if (token !== submission.current) return;
      setGuidance(result.guidance ?? "");
      setInteractionAttempts(result.attemptNumber);
      setInteractionFeedback({
        correct: result.correct,
        canRetry: result.canRetry,
        hint: !result.correct ? interaction.hint ?? "" : "",
        explanation: result.explanation ?? "",
      });
      if (result.correct || !result.canRetry) setCompletedCheckpointIndices((current) => new Set([...current, safeIndex]));
    } catch (cause) {
      if (token === submission.current) setError((cause as Error).message || "Could not submit this checkpoint.");
    } finally {
      if (token === submission.current) setSubmitting(false);
    }
  };

  const nextScene = () => {
    if (!canAdvanceLessonScene(!!scene?.interaction, interactionFeedback, completedCheckpointIndices.has(safeIndex))) return;
    if (safeIndex >= sceneCount - 1) {
      setPlaying(false);
      setCompleted(true);
      return;
    }
    setSceneIndex((current) => clampSceneIndex(current + 1, sceneCount));
  };
  useEffect(() => {
    if (!playing || !activeLesson || !audioStatus.didJustFinish) return;
    if (voiceSceneKey === `${activeLesson.id}:${safeIndex}`) nextScene();
  }, [playing, activeLesson?.id, safeIndex, audioStatus.didJustFinish, voiceSceneKey]);

  const previousScene = () => {
    setCompleted(false);
    setSceneIndex((current) => clampSceneIndex(current - 1, sceneCount));
  };

  const sceneOpacity = sceneProgress.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] });
  const sceneTranslate = sceneProgress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });


  if (activeLesson && scene) {
    return (
      <View style={[styles.player, { backgroundColor: palette.background, borderColor: palette.border }]}>
        <View style={styles.playerTop}>
          <TouchableOpacity onPress={closeLesson} accessibilityRole="button" accessibilityLabel="Back to lesson library" style={styles.backButton}>
            <MaterialCommunityIcons name="arrow-left" size={22} color={palette.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: palette.primary }]}>{activeLesson.subject} · {activeLesson.topic}</Text>
            <Text style={[styles.playerTitle, { color: palette.text }]}>{activeLesson.title}</Text>
          </View>
        </View>
        <TouchableOpacity
          accessibilityRole="adjustable"
          accessibilityLabel="Lesson progress"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(lessonProgressPct) }}
          accessibilityActions={[{name: "increment", label: "Forward ten seconds"}, {name: "decrement", label: "Back ten seconds"}]}
          onAccessibilityAction={({nativeEvent}) => {
            const delta = nativeEvent.actionName === "increment" ? 10000 : -10000;
            seekLessonTo(elapsed + narrationTimelineMs + delta);
          }}
          accessibilityHint="Tap to seek. Forward seeking stops at checkpoints until they are completed."
          onLayout={(event) => setProgressTrackWidth(event.nativeEvent.layout.width)}
          onPress={(event) => {
            if (progressTrackWidth > 0) seekLessonTo((event.nativeEvent.locationX / progressTrackWidth) * totalDuration);
          }}
          style={[styles.progressTrack, { backgroundColor: palette.border }]}
        >
          <Animated.View pointerEvents="none" style={[styles.progressFill, { width: progressWidth, backgroundColor: palette.primary }]} />
        </TouchableOpacity>
        <Text style={[styles.progressLabel, { color: palette.muted }]}>Scene {safeIndex + 1} of {sceneCount} · {formatLessonTime(elapsed)} / {formatLessonTime(totalDuration)}</Text>
        <Animated.View style={[styles.sceneCard, { backgroundColor: palette.surface, borderColor: palette.border, opacity: sceneOpacity, transform: [{ translateY: sceneTranslate }] }]}>
          <Text style={[styles.sceneType, { color: palette.primary }]}>{scene.sceneType.replace(/_/g, " ").toUpperCase()}</Text>
          <Text style={[styles.sceneTitle, { color: palette.text }]}>{scene.title}</Text>
          {!!guidance && <Text accessibilityLiveRegion="polite" style={{ color: palette.text }}>{guidance}</Text>}
          {!!error && <Text accessibilityRole="alert" style={{ color: palette.text }}>{error}</Text>}
          {scene.onScreenText ? <Text style={[styles.screenText, { color: palette.text, fontWeight: animationState?.emphasizeText ? "900" : "700" }]}>{scene.onScreenText}</Text> : null}
          {scene.sceneType === "diagram" ? (
            <View style={[styles.visualPanel, { backgroundColor: palette.primarySoft, transform: [{ translateX: animationState?.camera.x ?? 0 }, { translateY: animationState?.camera.y ?? 0 }, { scale: animationState?.camera.scale ?? 1 }] }]}>
              {scene.visual.label ? <Text style={[styles.visualLabel, { color: palette.text }]}>{scene.visual.label}</Text> : null}
              <View style={styles.diagramNodes}>
                {scene.visual.items.map((item, index) => {
                  const visible = animationState?.visibleItems.has(index) ?? true;
                  const highlighted = animationState?.highlightedItems.has(index) ?? false;
                  const motion = animationState?.itemMotion[index];
                  const visualOpacity = (visible ? 1 : 0) * (motion?.opacity ?? 1);
                  return (
                    <Animated.View key={`${item}-${index}`} accessibilityElementsHidden={!visible || visualOpacity < 0.05} importantForAccessibility={visible && visualOpacity >= 0.05 ? "auto" : "no-hide-descendants"} style={[styles.diagramNode, { opacity: visualOpacity, transform: [{ translateX: motion?.x ?? 0 }, { translateY: motion?.y ?? 0 }, { scale: (motion?.scale ?? 1) * (motion?.pulseScale ?? 1) }, { rotate: `${motion?.rotationDeg ?? 0}deg` }], backgroundColor: highlighted ? palette.primarySoft : palette.surface, borderColor: highlighted ? palette.primary : palette.border, borderRadius: motion?.borderRadius ?? 12 }]}>
                      <Text style={[styles.diagramNodeText, { color: palette.text }]}>{item}</Text>
                    </Animated.View>
                  );
                })}
              </View>
              {scene.visual.connections.map((connection, index) => {
                const visible = animationState?.visibleConnections.has(index) ?? true;
                const highlighted = animationState?.highlightedConnections.has(index) ?? false;
                if (!visible) return null;
                return <Text key={`${connection.from}-${connection.to}-${index}`} accessibilityLabel={`${connection.from} to ${connection.to}${connection.label ? `, ${connection.label}` : ""}`} style={[styles.connectionText, { color: highlighted ? palette.text : palette.primary, fontWeight: highlighted ? "700" : "400" }]}>{connection.from}  →  {connection.to}{connection.label ? ` · ${connection.label}` : ""}</Text>;
              })}
            </View>
          ) : null}
          {scene.sceneType === "equation" && scene.visual.equation ? <View style={[styles.equationPanel, { backgroundColor: palette.primarySoft }]}><Text style={[styles.equationText, { color: palette.text }]}>{scene.visual.equation}</Text></View> : null}
          {scene.sceneType === "step_sequence" ? (
            <View style={[styles.visualPanel, { backgroundColor: palette.primarySoft }]}>
              {scene.visual.steps.map((step, index) => {
                const visible = animationState?.visibleSteps.has(index) ?? true;
                const highlighted = animationState?.highlightedSteps.has(index) ?? false;
                return <Animated.View key={`${step}-${index}`} accessibilityElementsHidden={!visible} importantForAccessibility={visible ? "auto" : "no-hide-descendants"} style={[styles.stepRow, { backgroundColor: palette.surface, opacity: visible ? 1 : 0, borderWidth: highlighted ? 2 : 0, borderColor: palette.primary }]}><Text style={[styles.stepNumber, { color: palette.primary }]}>{index + 1}</Text><Text style={[styles.stepText, { color: palette.text, fontWeight: highlighted ? "900" : "600" }]}>{step}</Text></Animated.View>;
              })}
            </View>
          ) : null}
          {showCaptions && activeCaption ? <Text accessibilityLabel="Synchronized caption" style={[styles.narration, { color: palette.text }]}>{activeCaption}</Text> : null}
          {activeLesson.offlineCached ? <Text style={[styles.progressLabel, { color: palette.muted }]}>{offlineNarrationReady ? "Offline lesson · narration available offline" : "Offline lesson · narration is not downloaded"}</Text> : null}
          <TouchableOpacity onPress={() => void listenToScene()} disabled={voiceLoading} accessibilityRole="button" accessibilityLabel={audioStatus.playing && voiceSceneKey === `${activeLesson.id}:${safeIndex}` ? "Pause narration" : "Listen to scene narration"} style={[styles.voiceButton, { borderColor: palette.border, backgroundColor: palette.surface }]}>
            <MaterialCommunityIcons name={voiceLoading || audioStatus.isBuffering ? "loading" : audioStatus.playing && voiceSceneKey === `${activeLesson.id}:${safeIndex}` ? "pause-circle" : "volume-high"} size={22} color={palette.primary} />
            <Text style={[styles.voiceButtonText, { color: palette.text }]}>{voiceLoading || audioStatus.isBuffering ? "Loading narration…" : audioStatus.playing && voiceSceneKey === `${activeLesson.id}:${safeIndex}` ? "Pause narration" : voiceSceneKey === `${activeLesson.id}:${safeIndex}` && audioStatus.didJustFinish ? "Replay narration" : "Listen to narration"}</Text>
          </TouchableOpacity>
          {voiceError ? <Text style={[styles.voiceError, { color: palette.danger }]}>{voiceError}</Text> : null}
          <View style={styles.accessibilityControls}>
            <TouchableOpacity onPress={() => setShowCaptions((value) => !value)} accessibilityRole="button" accessibilityState={{ selected: showCaptions }} style={[styles.smallControlButton, { borderColor: palette.border, backgroundColor: palette.surface }]}>
              <MaterialCommunityIcons name="closed-caption" size={18} color={showCaptions ? palette.primary : palette.muted} />
              <Text style={[styles.smallControlText, { color: palette.text }]}>{showCaptions ? "Captions on" : "Captions off"}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setPlaybackRate((rate) => getNextLessonPlaybackRate(rate))} accessibilityRole="button" accessibilityLabel={`Narration speed ${playbackRate} times. Change speed`} style={[styles.smallControlButton, { borderColor: palette.border, backgroundColor: palette.surface }]}>
              <MaterialCommunityIcons name="speedometer" size={18} color={palette.primary} />
              <Text style={[styles.smallControlText, { color: palette.text }]}>{playbackRate}× speed</Text>
            </TouchableOpacity>
          </View>
          {scene.sceneType === "checkpoint" ? <View style={[styles.checkpoint, { backgroundColor: palette.successSoft }]}>
            {completedCheckpointIndices.has(safeIndex) && !interactionFeedback
              ? <Text style={{color: palette.text}}>Checkpoint already completed. You can continue.</Text>
              : scene.interaction ? <View style={{ flex: 1, gap: spacing["2"] }}>
              <Text style={[styles.checkpointText, { color: palette.text }]}>{scene.interaction.prompt}</Text>
              <Text style={[styles.progressLabel, { color: palette.muted }]}>Attempt {Math.min(interactionAttempts + (interactionFeedback ? 0 : 1), scene.interaction.maxAttempts ?? 3)} of {scene.interaction.maxAttempts ?? 3}</Text>
              {scene.interaction.type === "parameter_change" && scene.interaction.parameterControl ? <View style={{ gap: spacing["2"] }}>
                <Text style={[styles.checkpointText, { color: palette.text }]}>{scene.interaction.parameterControl.name}{scene.interaction.parameterControl.unit ? ` (${scene.interaction.parameterControl.unit})` : ""}</Text>
                <TextInput accessibilityLabel={`Enter ${scene.interaction.parameterControl.name}`} keyboardType="decimal-pad" value={parameterInput} editable={!interactionFeedback || interactionFeedback.canRetry} onChangeText={(value) => { setParameterInput(value); setInteractionFeedback(null); }} placeholder={`${scene.interaction.parameterControl.min} – ${scene.interaction.parameterControl.max}`} placeholderTextColor={palette.muted} style={{ minHeight: 48, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, paddingHorizontal: spacing["3"], color: palette.text, backgroundColor: palette.surface, fontSize: typeScale.size.md }} />
                <Text style={[styles.progressLabel, { color: palette.muted }]}>Range {scene.interaction.parameterControl.min}–{scene.interaction.parameterControl.max} · Step {scene.interaction.parameterControl.step}</Text>
                <View style={{ flexDirection: "row", gap: spacing["2"] }}>
                  {[-1, 1].map((direction) => <TouchableOpacity key={direction} accessibilityRole="button" accessibilityLabel={direction < 0 ? "Decrease parameter" : "Increase parameter"} disabled={!!interactionFeedback && !interactionFeedback.canRetry} onPress={() => {
                    const current = parameterInput.trim() === "" ? scene.interaction!.parameterControl!.initialValue : Number(parameterInput);
                    const next = Math.min(scene.interaction!.parameterControl!.max, Math.max(scene.interaction!.parameterControl!.min, current + direction * scene.interaction!.parameterControl!.step));
                    setParameterInput(String(Number(next.toFixed(8))));
                    setInteractionFeedback(null);
                  }} style={[styles.smallControlButton, { borderColor: palette.border, backgroundColor: palette.surface, flex: 1 }]}><Text style={[styles.controlText, { color: palette.text }]}>{direction < 0 ? "− Decrease" : "+ Increase"}</Text></TouchableOpacity>)}
                </View>
              </View> : scene.interaction.type === "trace" && scene.interaction.traceControl ? <View style={{ gap: spacing["2"] }}>
                <Text style={[styles.progressLabel, { color: palette.muted }]}>Enter the final value for each variable, in the order shown.</Text>
                {scene.interaction.traceControl.variables.map((variable, index) => <View key={variable} style={{ gap: spacing["1"] }}>
                  <Text style={[styles.checkpointText, { color: palette.text }]}>{variable}</Text>
                  <TextInput accessibilityLabel={`Final value for ${variable}`} value={traceStateInputs[index] ?? ""} editable={!interactionFeedback || interactionFeedback.canRetry} onChangeText={(value) => {
                    setTraceStateInputs((current) => { const next = [...current]; next[index] = value; return next; });
                    setInteractionFeedback(null);
                  }} placeholder={`Initial: ${scene.interaction!.traceControl!.initialState[index]}`} placeholderTextColor={palette.muted} style={{ minHeight: 48, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, paddingHorizontal: spacing["3"], color: palette.text, backgroundColor: palette.surface, fontSize: typeScale.size.md }} />
                  <Text style={[styles.progressLabel, { color: palette.muted }]}>Initial value: {scene.interaction!.traceControl!.initialState[index]}</Text>
                </View>)}
              </View> : scene.interaction.type === "matching" && scene.interaction.matchingPrompts ? scene.interaction.matchingPrompts.map((prompt, promptIndex) => {
                const selections = interactionSelection.length === scene.interaction!.matchingPrompts!.length ? interactionSelection : Array(scene.interaction!.matchingPrompts!.length).fill(-1);
                return <View key={promptIndex} style={{ gap: spacing["2"] }}>
                  <Text style={[styles.checkpointText, { color: palette.text }]}>{prompt}</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing["2"] }}>
                    {scene.interaction!.options.map((option, optionIndex) => {
                      const selected = selections[promptIndex] === optionIndex;
                      const used = selections.some((value, rowIndex) => rowIndex !== promptIndex && value === optionIndex);
                      return <TouchableOpacity key={optionIndex} accessibilityRole="button" accessibilityState={{ selected, disabled: used }} disabled={(!!interactionFeedback && !interactionFeedback.canRetry) || used} onPress={() => {
                        setInteractionFeedback(null);
                        setInteractionSelection(current => {
                          const next = current.length === scene.interaction!.matchingPrompts!.length ? [...current] : Array(scene.interaction!.matchingPrompts!.length).fill(-1);
                          next[promptIndex] = optionIndex;
                          return next;
                        });
                      }} style={{ borderWidth: 1, borderColor: selected ? palette.primary : palette.border, backgroundColor: selected ? palette.primarySoft : palette.surface, padding: spacing["3"], borderRadius: radius.md }}>
                        <Text style={[styles.checkpointText, { color: selected ? palette.primary : palette.text }]}>{option}</Text>
                      </TouchableOpacity>;
                    })}
                  </View>
                </View>;
              }) : scene.interaction.options.map((option, index) => {
                const selected = interactionSelection.includes(index);
                return <TouchableOpacity key={index} accessibilityRole="button" accessibilityState={{ selected }} disabled={!!interactionFeedback && !interactionFeedback.canRetry} onPress={() => {
                  setInteractionFeedback(null);
                  setInteractionSelection(current => {
                    if (scene.interaction?.type === "ordering" || scene.interaction?.type === "multiple_choice") return current.includes(index) ? current.filter(value => value !== index) : [...current, index];
                    return [index];
                  });
                }} style={{ borderWidth: 1, borderColor: selected ? palette.primary : palette.border, backgroundColor: selected ? palette.primarySoft : palette.surface, padding: spacing["3"], borderRadius: radius.md }}>
                  <Text style={[styles.checkpointText, { color: selected ? palette.primary : palette.text }]}>{scene.interaction?.type === "ordering" && selected ? (interactionSelection.indexOf(index) + 1) + ". " : ""}{option}</Text>
                </TouchableOpacity>;
              })}
              {scene.interaction.type === "ordering" ? <Text style={[styles.progressLabel, { color: palette.muted }]}>Tap in the correct order. Tap again to remove.</Text> : null}
              {scene.interaction.type === "matching" ? <Text style={[styles.progressLabel, { color: palette.muted }]}>Match every prompt to a different option.</Text> : null}
              {submitting ? <ActivityIndicator accessibilityLabel="Checking answer" /> : !interactionFeedback ? <TouchableOpacity disabled={scene.interaction.type === "parameter_change" ? parameterInput.trim() === "" || !Number.isFinite(Number(parameterInput)) : scene.interaction.type === "trace" && scene.interaction.traceControl ? traceStateInputs.length !== scene.interaction.traceControl.variables.length || traceStateInputs.some(value => value.trim() === "") : scene.interaction.type === "matching" ? interactionSelection.length !== scene.interaction.matchingPrompts?.length || interactionSelection.some(value => value < 0) : interactionSelection.length === 0} onPress={submitLessonInteraction} style={[styles.voiceButton, { backgroundColor: palette.primary, borderColor: palette.primary, opacity: interactionSelection.length === 0 ? 0.5 : 1 }]}><Text style={[styles.voiceButtonText, { color: palette.onPrimary }]}>Check answer</Text></TouchableOpacity> : <View style={{ gap: spacing["2"] }}>
                <Text style={[styles.checkpointText, { color: interactionFeedback.correct ? palette.success : palette.danger }]}>{interactionFeedback.correct ? "Correct!" : "Not quite."}</Text>
                {interactionFeedback.hint ? <Text style={[styles.checkpointText, { color: palette.text }]}>Hint: {interactionFeedback.hint}</Text> : null}
                <Text style={[styles.checkpointText, { color: palette.text }]}>{interactionFeedback.explanation}</Text>
                {interactionFeedback.canRetry ? <TouchableOpacity onPress={() => { setInteractionSelection([]); if (scene.interaction?.traceControl) setTraceStateInputs([...scene.interaction.traceControl.initialState]); setInteractionFeedback(null); }} style={[styles.voiceButton, { borderColor: palette.border }]}><Text style={[styles.voiceButtonText, { color: palette.text }]}>Try again</Text></TouchableOpacity> : null}
              </View>}
            </View> : <><MaterialCommunityIcons name="check-circle" size={20} color={palette.success} /><Text style={[styles.checkpointText, { color: palette.text }]}>{completed ? "Lesson completed. You can replay or return to the library." : "Pause and recall the key idea before finishing."}</Text></>}
          </View> : null}
        </Animated.View>
        <TouchableOpacity onPress={() => setShowNotes((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: showNotes }} style={[styles.notesToggle, { borderColor: palette.border }]}>
          <Text style={[styles.controlText, { color: palette.text }]}>{showNotes ? "Hide lesson notes" : "Read lesson notes"}</Text>
          <MaterialCommunityIcons name={showNotes ? "chevron-up" : "chevron-down"} size={20} color={palette.text} />
        </TouchableOpacity>
        {showNotes ? <View style={[styles.notesCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          {activeLesson.script.sections.map((section, index) => <View key={`${section.heading}-${index}`} style={styles.notesSection}>
            <Text style={[styles.notesHeading, { color: palette.text }]}>{section.heading}</Text>
            <Text style={[styles.notesBody, { color: palette.text }]}>{section.explanation}</Text>
            {section.example ? <Text style={[styles.notesExample, { color: palette.muted }]}>Example: {section.example}</Text> : null}
          </View>)}
          <Text style={[styles.notesHeading, { color: palette.text }]}>Key takeaways</Text>
          {activeLesson.script.keyTakeaways.map((item, index) => <Text key={`${item}-${index}`} style={[styles.notesBody, { color: palette.text }]}>• {item}</Text>)}
        </View> : null}
        <View style={styles.seekControls}>
          <TouchableOpacity onPress={() => seekSceneBy(-10000)} disabled={timelineMs <= 0} accessibilityRole="button" accessibilityLabel="Rewind 10 seconds" style={[styles.seekButton, { borderColor: palette.border, opacity: timelineMs <= 0 ? 0.4 : 1 }]}><MaterialCommunityIcons name="rewind-10" size={20} color={palette.text} /><Text style={[styles.controlText, { color: palette.text }]}>10 sec</Text></TouchableOpacity>
          <Text style={[styles.seekTime, { color: palette.muted }]}>{formatLessonTime(narrationTimelineMs)} / {formatLessonTime(scene.durationMs)}</Text>
          <TouchableOpacity onPress={() => seekSceneBy(10000)} disabled={timelineMs >= scene.durationMs} accessibilityRole="button" accessibilityLabel="Forward 10 seconds" style={[styles.seekButton, { borderColor: palette.border, opacity: timelineMs >= scene.durationMs ? 0.4 : 1 }]}><Text style={[styles.controlText, { color: palette.text }]}>10 sec</Text><MaterialCommunityIcons name="fast-forward-10" size={20} color={palette.text} /></TouchableOpacity>
        </View>
        <View style={styles.playerControls}>
          <TouchableOpacity onPress={previousScene} disabled={safeIndex === 0} accessibilityRole="button" accessibilityLabel="Previous scene" style={[styles.controlButton, { borderColor: palette.border, opacity: safeIndex === 0 ? 0.35 : 1 }]}><MaterialCommunityIcons name="chevron-left" size={25} color={palette.text} /><Text style={[styles.controlText, { color: palette.text }]}>Back</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { if (completed && safeIndex === sceneCount - 1) {
            audioPlayer.pause();
            setVoiceSceneKey("");
            timelineRef.current = 0;
            setTimelineMs(0);
            setCompleted(false);
            setSceneIndex(0);
            setPlaying(true);
          } else if (voiceSceneKey === audioSceneKey && audioStatus.isLoaded) {
            if (audioStatus.playing) { audioPlayer.pause(); setPlaying(false); }
            else { setPlaying(true); void listenToScene(); }
          } else setPlaying(value => !value); }} accessibilityRole="button" accessibilityLabel={playing ? "Pause lesson" : "Play lesson"} style={[styles.playButton, { backgroundColor: palette.primary }]}><MaterialCommunityIcons name={playing ? "pause" : "play"} size={22} color={palette.onPrimary} /><Text style={[styles.playText, { color: palette.onPrimary }]}>{playing ? "Pause" : completed ? "Replay" : "Play"}</Text></TouchableOpacity>
          <TouchableOpacity onPress={nextScene} disabled={!canAdvanceLessonScene(!!scene.interaction, interactionFeedback, completedCheckpointIndices.has(safeIndex))} accessibilityRole="button" accessibilityLabel={safeIndex === sceneCount - 1 ? "Finish lesson" : "Next scene"} style={[styles.controlButton, { borderColor: palette.border, opacity: scene.interaction && interactionFeedback?.correct !== true ? 0.4 : 1 }]}><Text style={[styles.controlText, { color: palette.text }]}>{safeIndex === sceneCount - 1 ? "Finish" : "Next"}</Text><MaterialCommunityIcons name="chevron-right" size={25} color={palette.text} /></TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.library, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.libraryHeader}>
        <View style={[styles.libraryIcon, { backgroundColor: palette.primarySoft }]}><MaterialCommunityIcons name="movie-open-play" size={23} color={palette.primary} /></View>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[styles.libraryTitle, { color: palette.text }]}>Lesson library</Text>
          <Text style={[styles.librarySubtitle, { color: palette.muted }]}>Watch examples and try checkpoints</Text>
        </View>
        <TouchableOpacity style={styles.downloadButton} onPress={() => void refresh()} disabled={loading} accessibilityRole="button" accessibilityLabel="Refresh published lessons"><MaterialCommunityIcons name="refresh" size={21} color={palette.primary} /></TouchableOpacity>
      </View>
      {loading ? <ActivityIndicator color={palette.primary} style={{ marginVertical: 16 }} /> :
        error ? <View>
          <Text accessibilityRole="alert" style={[styles.emptyText, { color: palette.danger }]}>{error}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => void refresh()} style={styles.catalogAction}>
            <Text style={{color: palette.primary}}>Try again</Text>
          </TouchableOpacity>
        </View> : !lessons.length ?
          <Text style={[styles.emptyText, { color: palette.muted }]}>No published lessons yet. Check back after your instructor publishes one.</Text> :
        <>
          <View style={[styles.searchBox, {borderColor: palette.border}]}>
            <MaterialCommunityIcons name="magnify" size={22} color={palette.muted} />
            <TextInput value={query} onChangeText={setQuery} accessibilityLabel="Search lessons"
              placeholder="Title, subject or topic" placeholderTextColor={palette.muted} autoCorrect={false}
              returnKeyType="search" style={{flex: 1, minHeight: 48, color: palette.text, fontSize: 16}} />
            {query.length > 0 && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear lesson search"
              onPress={() => setQuery("")} style={styles.downloadButton}>
              <MaterialCommunityIcons name="close" size={20} color={palette.muted} />
            </TouchableOpacity>}
          </View>
          <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
            contentContainerStyle={{gap: 8, paddingVertical: 8}}>
            {[null, ...subjects].map(item => <TouchableOpacity key={item === null ? "all" : "subject-" + item}
              accessibilityRole="button" accessibilityState={{selected: subject === item}}
              onPress={() => setSubject(item)} style={[styles.filterChip, {borderColor: item === subject ? palette.primary : palette.border,
                backgroundColor: item === subject ? palette.primarySoft : palette.surface}]}>
              <Text style={{fontWeight: "600", color: item === subject ? palette.primary : palette.text}}>{item ?? "All subjects"}</Text>
            </TouchableOpacity>)}
          </ScrollView>
          <View style={styles.catalogMeta}>
            <Text accessibilityLiveRegion="polite" style={{color: palette.muted}}>{filtered.length} of {lessons.length} lessons</Text>
            <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{checked: offline}}
              onPress={() => setOffline(!offline)} style={styles.catalogAction}>
              <MaterialCommunityIcons name={offline ? "checkbox-marked" : "checkbox-blank-outline"} size={20} color={palette.primary} />
              <Text style={{color: palette.text}}>Downloaded only</Text>
            </TouchableOpacity>
          </View>
          {!filtered.length && <View>
            <Text style={[styles.emptyText, {color: palette.muted}]}>{offline && !downloadedLessonIds.size
              ? "Download a lesson first to use it offline." : "No lessons match these filters."}</Text>
            <TouchableOpacity accessibilityRole="button" onPress={resetFilters} style={styles.catalogAction}>
              <Text style={{color: palette.primary}}>Reset filters</Text>
            </TouchableOpacity>
          </View>}
          {filtered.slice(0, limit).map(lesson => {
            const saved = downloadedLessonIds.has(lesson.id);
            const opening = openingLessonId === lesson.id;
            const working = downloadingLessonId === lesson.id;
            return <View key={lesson.id} style={[styles.lessonRow, {borderColor: palette.border}]}>
              <TouchableOpacity accessibilityRole="button" disabled={!!openingLessonId || working}
                onPress={() => void openLesson(lesson)} style={styles.lessonOpen}>
                <View style={{flex: 1, gap: 4}}>
                  {lesson.recommendation && <Text style={{color: palette.primary, fontWeight: "700"}}>{lesson.recommendation}</Text>}
                  <Text style={[styles.lessonTitle, {color: palette.text}]}>{lesson.title}</Text>
                  <Text style={[styles.lessonMeta, {color: palette.muted}]}>{lesson.subject} · {lesson.topic}</Text>
                </View>
                {opening ? <ActivityIndicator color={palette.primary} /> :
                  <MaterialCommunityIcons name="play-circle" size={34} color={palette.primary} />}
              </TouchableOpacity>
              <View style={styles.catalogMeta}>
                <Text style={{color: palette.muted}}>{lesson.package ? "Version " + lesson.package.version : "Published lesson"}</Text>
                <TouchableOpacity accessibilityRole="button" disabled={!!downloadingLessonId || !!openingLessonId}
                  accessibilityLabel={(saved ? "Remove offline copy of " : "Download ") + lesson.title}
                  onPress={() => saved ? Alert.alert("Remove download?", lesson.title + " will no longer be available offline.", [
                    {text: "Cancel", style: "cancel"},
                    {text: "Remove", style: "destructive", onPress: () => void removeOfflineDownload(lesson)},
                  ]) : void downloadForOffline(lesson)} style={styles.catalogAction}>
                  {working ? <ActivityIndicator color={palette.primary} /> : <MaterialCommunityIcons name={saved ? "check-circle" : "download"} size={19} color={palette.primary} />}
                  <Text style={{color: palette.primary, fontWeight: "600"}}>{working ? "Working…" : saved ? "Downloaded" : "Download"}</Text>
                </TouchableOpacity>
              </View>
            </View>;
          })}
          {filtered.length > limit && <TouchableOpacity accessibilityRole="button" onPress={() => setLimit(n => n + 12)} style={styles.catalogAction}>
            <Text style={{color: palette.primary}}>Show more lessons</Text>
          </TouchableOpacity>}
        </>}
      {downloadError ? <Text style={[styles.voiceError, { color: palette.danger }]}>{downloadError}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  library: { marginTop: spacing["4"], borderWidth: 1, borderRadius: radius.xl, padding: spacing["4"], gap: spacing["3"] },
  libraryHeader: { flexDirection: "row", alignItems: "center", gap: spacing["3"] },
  libraryIcon: { width: 44, height: 44, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  libraryTitle: { fontSize: typeScale.size.lg, fontWeight: "800" },
  librarySubtitle: { fontSize: typeScale.size.sm, marginTop: 3 },
  emptyText: { fontSize: typeScale.size.sm, lineHeight: 20 },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 12, borderRadius: 14, borderWidth: 1 },
  filterChip: { borderWidth: 1, borderRadius: 22, paddingHorizontal: 14, minHeight: 44, justifyContent: "center" },
  catalogMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 10 },
  catalogAction: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 46, gap: 6 },
  lessonRow: { paddingTop: 14, borderTopWidth: 1, gap: 4 },
  lessonOpen: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50 },
  downloadButton: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  lessonTitle: { fontSize: typeScale.size.md, fontWeight: "800" },
  lessonMeta: { fontSize: typeScale.size.xs, marginTop: 4 },
  player: { marginTop: spacing["4"], borderWidth: 1, borderRadius: radius.xl, padding: spacing["4"], gap: spacing["3"] },
  playerTop: { flexDirection: "row", alignItems: "center", gap: spacing["3"] },
  backButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1, textTransform: "uppercase" },
  playerTitle: { fontSize: typeScale.size.lg, fontWeight: "900", marginTop: 3 },
  progressTrack: { height: 12, borderRadius: 8, overflow: "hidden", justifyContent: "center" },
  progressFill: { height: 12, borderRadius: 8 },
  progressLabel: { fontSize: typeScale.size.xs },
  sceneCard: { borderWidth: 1, borderRadius: radius.lg, padding: spacing["4"], gap: spacing["3"], minHeight: 260 },
  sceneType: { fontSize: 10, fontWeight: "900", letterSpacing: 1.3 },
  sceneTitle: { fontSize: typeScale.size.xl, fontWeight: "900" },
  screenText: { fontSize: typeScale.size.lg, fontWeight: "800", textAlign: "center", paddingVertical: spacing["2"] },
  visualPanel: { borderRadius: radius.lg, padding: spacing["3"], gap: spacing["2"] },
  visualLabel: { fontSize: typeScale.size.sm, fontWeight: "800", textAlign: "center" },
  diagramNodes: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing["2"] },
  diagramNode: { borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: spacing["3"], paddingVertical: spacing["2"], maxWidth: "100%" },
  diagramNodeText: { fontSize: typeScale.size.sm, fontWeight: "800", textAlign: "center" },
  connectionText: { fontSize: typeScale.size.xs, fontWeight: "700", textAlign: "center" },
  equationPanel: { borderRadius: radius.lg, padding: spacing["4"], alignItems: "center" },
  equationText: { fontSize: typeScale.size.xl, fontWeight: "900", textAlign: "center" },
  stepRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing["2"], padding: spacing["3"], borderRadius: radius.md },
  stepNumber: { fontWeight: "900", fontSize: typeScale.size.md },
  stepText: { flex: 1, fontSize: typeScale.size.sm, lineHeight: 20, fontWeight: "600" },
  narration: { fontSize: typeScale.size.md, lineHeight: 24 },
  checkpoint: { flexDirection: "row", alignItems: "center", gap: spacing["2"], padding: spacing["3"], borderRadius: radius.md },
  checkpointText: { flex: 1, fontSize: typeScale.size.sm, fontWeight: "700", lineHeight: 19 },
  accessibilityControls: { flexDirection: "row", gap: spacing["2"], flexWrap: "wrap" },
  smallControlButton: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing["2"], borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing["3"], paddingVertical: spacing["2"] },
  smallControlText: { fontSize: typeScale.size.xs, fontWeight: "700" },
  voiceButton: { minHeight: 44, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing["3"], flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing["2"] },
  voiceButtonText: { fontSize: typeScale.size.sm, fontWeight: "800" },
  voiceError: { fontSize: typeScale.size.xs, lineHeight: 18 },
  notesToggle: { minHeight: 42, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing["3"], flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  notesCard: { borderWidth: 1, borderRadius: radius.lg, padding: spacing["3"], gap: spacing["3"] },
  notesSection: { gap: spacing["2"] },
  notesHeading: { fontSize: typeScale.size.md, fontWeight: "900" },
  notesBody: { fontSize: typeScale.size.sm, lineHeight: 21 },
  notesExample: { fontSize: typeScale.size.sm, lineHeight: 20, fontStyle: "italic" },
  seekControls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing["2"] },
  seekButton: { minHeight: 40, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing["3"], flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing["1"] },
  seekTime: { fontSize: typeScale.size.xs, fontWeight: "700", fontVariant: ["tabular-nums"] },
  playerControls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing["2"] },
  controlButton: { minHeight: 44, borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: spacing["2"], flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
  controlText: { fontSize: typeScale.size.sm, fontWeight: "800" },
  playButton: { minHeight: 46, flex: 1, borderRadius: radius.lg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing["2"] },
  playText: { fontWeight: "900", fontSize: typeScale.size.md },
});
