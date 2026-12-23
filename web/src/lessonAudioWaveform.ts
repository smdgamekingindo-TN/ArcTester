export type LessonAudioCaption = { startMs: number; endMs: number; text: string };
export type WaveformPeak = { min: number; max: number };

export function buildWaveformPeaks(channels: Float32Array[], bucketCount = 96): WaveformPeak[] {
  if (!Number.isInteger(bucketCount) || bucketCount < 1 || channels.length === 0) return [];
  const sampleCount = Math.max(0, ...channels.map((channel) => channel.length));
  if (sampleCount === 0) return Array.from({ length: bucketCount }, () => ({ min: 0, max: 0 }));
  return Array.from({ length: bucketCount }, (_, bucket) => {
    const start = Math.floor(bucket * sampleCount / bucketCount);
    const end = Math.max(start + 1, Math.floor((bucket + 1) * sampleCount / bucketCount));
    let min = 0;
    let max = 0;
    for (const channel of channels) {
      for (let index = start; index < Math.min(end, channel.length); index += 1) {
        const sample = Number.isFinite(channel[index]) ? channel[index] : 0;
        min = Math.min(min, sample);
        max = Math.max(max, sample);
      }
    }
    return { min, max };
  });
}

export function getWaveformTimelineDuration(sceneDurationMs: number, audioDurationMs: number): number {
  const scene = Number.isFinite(sceneDurationMs) ? Math.max(0, sceneDurationMs) : 0;
  const audio = Number.isFinite(audioDurationMs) ? Math.max(0, audioDurationMs) : 0;
  return Math.max(scene, audio);
}

export function waveformPositionToMs(clientX: number, left: number, width: number, durationMs: number): number {
  if (![clientX, left, width, durationMs].every(Number.isFinite) || width <= 0 || durationMs <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, (clientX - left) / width)) * durationMs);
}

export function getCaptionWaveformSegments(captions: LessonAudioCaption[], durationMs: number) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return [];
  return captions.flatMap((caption, index) => {
    const startMs = Math.max(0, Math.min(durationMs, Number(caption.startMs) || 0));
    const endMs = Math.max(startMs, Math.min(durationMs, Number(caption.endMs) || 0));
    if (endMs <= startMs) return [];
    return [{ index, startMs, endMs, leftPct: startMs / durationMs * 100, widthPct: (endMs - startMs) / durationMs * 100, text: caption.text }];
  });
}


/** Convert the media element's seconds clock into a bounded scene-local millisecond clock. */
export function audioClockToTimelineMs(currentTimeSeconds: number, sceneDurationMs: number): number {
  if (!Number.isFinite(currentTimeSeconds) || !Number.isFinite(sceneDurationMs) || sceneDurationMs <= 0) return 0;
  return Math.max(0, Math.min(sceneDurationMs, currentTimeSeconds * 1000));
}

/** Keyboard seek delta in seconds; Home/End jump to media boundaries. */
export function waveformKeyboardSeek(currentSeconds: number, durationSeconds: number, key: string): number | null {
  if (!Number.isFinite(currentSeconds) || !Number.isFinite(durationSeconds) || durationSeconds < 0) return null;
  const current = Math.max(0, Math.min(durationSeconds, currentSeconds));
  const delta = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : key === "PageDown" ? -5 : key === "PageUp" ? 5 : 0;
  if (key === "Home") return 0;
  if (key === "End") return durationSeconds;
  if (!delta) return null;
  return Math.max(0, Math.min(durationSeconds, current + delta));
}


/** Format a non-negative timeline timestamp as minutes, seconds and tenths. */
export function formatWaveformTimestamp(milliseconds: number): string {
  const safeMs = Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
  const tenths = Math.floor(safeMs / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  const fraction = tenths % 10;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${fraction}`;
}


/** Return the first caption cue containing the playhead, or null when between cues. */
export function getActiveCaptionCueIndex(captions: LessonAudioCaption[], currentMs: number): number | null {
  if (!Number.isFinite(currentMs) || currentMs < 0) return null;
  const index = captions.findIndex(caption => Number.isFinite(caption.startMs) && Number.isFinite(caption.endMs) && caption.endMs > caption.startMs && currentMs >= caption.startMs && currentMs < caption.endMs);
  return index < 0 ? null : index;
}

/** Clamp a caption cue start to the available audio preview duration. */
export function captionCueSeekMs(startMs: number, audioDurationMs: number): number {
  if (!Number.isFinite(startMs) || !Number.isFinite(audioDurationMs) || audioDurationMs <= 0) return 0;
  return Math.max(0, Math.min(audioDurationMs, startMs));
}

/** Accept browser-recognized audio MIME types and common audio extensions when MIME is absent. */
export function getAudioFileValidationError(file: { type: string; name: string; size: number }): string | null {
  if (!Number.isFinite(file.size) || file.size <= 0) return "The selected audio file is empty.";
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const knownAudioExtension = ["aac", "flac", "m4a", "mp3", "oga", "ogg", "opus", "wav", "weba", "webm"].includes(extension);
  if (file.type.toLowerCase().startsWith("audio/") || knownAudioExtension) return null;
  return "Choose a supported audio file (for example, MP3, WAV, OGG, or M4A).";
}
