import { useEffect, useRef, useState } from "react";
import "./LessonAudioWaveform.css";
import { buildWaveformPeaks, captionCueSeekMs, formatWaveformTimestamp, getActiveCaptionCueIndex, getAudioFileValidationError, getCaptionWaveformSegments, getWaveformTimelineDuration, waveformKeyboardSeek, waveformPositionToMs, type LessonAudioCaption } from "./lessonAudioWaveform";

type Props = { sceneDurationMs: number; captions: LessonAudioCaption[] };

export default function LessonAudioWaveform({ sceneDurationMs, captions }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const waveformRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const audioLoadIdRef = useRef(0);
  const [audioUrl, setAudioUrl] = useState("");
  const [peaks, setPeaks] = useState<{ min: number; max: number }[]>([]);
  const [audioDurationMs, setAudioDurationMs] = useState(0);
  const [currentMs, setCurrentMs] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  useEffect(() => () => { audioLoadIdRef.current += 1; }, []);

  async function loadAudio(file?: File) {
    const loadId = ++audioLoadIdRef.current;
    setError("");
    setPeaks([]);
    setCurrentMs(0);
    setAudioDurationMs(0);
    setAudioUrl("");
    if (!file) return;
    const validationError = getAudioFileValidationError(file);
    if (validationError) { setError(validationError); return; }
    const url = URL.createObjectURL(file);
    setAudioUrl(url);
    let context: AudioContext | null = null;
    try {
      context = new AudioContext();
      const decoded = await context.decodeAudioData(await file.arrayBuffer());
      if (loadId !== audioLoadIdRef.current) return;
      const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index));
      setPeaks(buildWaveformPeaks(channels));
      setAudioDurationMs(decoded.duration * 1000);
    } catch {
      if (loadId === audioLoadIdRef.current) {
        URL.revokeObjectURL(url);
        setAudioUrl("");
        setError("This audio file could not be decoded by the browser.");
      }
    } finally {
      await context?.close().catch(() => undefined);
    }
  }

  function seek(clientX: number) {
    const bounds = waveformRef.current?.getBoundingClientRect();
    const audio = audioRef.current;
    if (!bounds || !audio || !audioDurationMs) return;
    const timelineDurationMs = getWaveformTimelineDuration(sceneDurationMs, audioDurationMs);
    const timelinePosition = waveformPositionToMs(clientX, bounds.left, bounds.width, timelineDurationMs);
    const audioPosition = Math.min(audioDurationMs, timelinePosition);
    audio.currentTime = audioPosition / 1000;
    setCurrentMs(audioPosition);
  }

  const timelineDurationMs = getWaveformTimelineDuration(sceneDurationMs, audioDurationMs);
  const segments = getCaptionWaveformSegments(captions, timelineDurationMs);
  const activeCaptionCueIndex = getActiveCaptionCueIndex(captions, currentMs);
  const playheadPct = timelineDurationMs > 0 ? Math.min(100, currentMs / timelineDurationMs * 100) : 0;
  const audioWidthPct = timelineDurationMs > 0 ? audioDurationMs / timelineDurationMs * 100 : 0;
  const renderedLoadId = audioLoadIdRef.current;

  return <section className="lesson-audio-waveform" aria-label="Narration waveform editor">
    <div className="lesson-scene-top"><strong>Narration waveform</strong><small>{peaks.length ? "Local preview · not uploaded" : "Load audio to inspect timing"}</small></div>
    <label>Audio file for waveform preview<input aria-label="Load narration audio for waveform" type="file" accept="audio/*" onChange={event => void loadAudio(event.target.files?.[0])}/></label>
    {error && <p className="error" role="alert">{error}</p>}
    {audioUrl && <>
      <audio key={audioUrl} ref={audioRef} src={audioUrl} controls preload="metadata" onError={() => { if (renderedLoadId === audioLoadIdRef.current) setError("The browser could not play this audio file. Try converting it to MP3 or WAV."); }} onTimeUpdate={event => { const time = event.currentTarget.currentTime; if (renderedLoadId === audioLoadIdRef.current && Number.isFinite(time)) setCurrentMs(time * 1000); }} onLoadedMetadata={event => { const duration = event.currentTarget.duration; if (renderedLoadId === audioLoadIdRef.current && Number.isFinite(duration) && duration > 0) setAudioDurationMs(duration * 1000); }} />
      <div className="lesson-audio-playback-status"><output aria-label="Narration playback position">{formatWaveformTimestamp(currentMs)} / {formatWaveformTimestamp(audioDurationMs)}</output><span>{activeCaptionCueIndex === null ? "No caption cue at this position" : `Caption ${activeCaptionCueIndex + 1}: ${captions[activeCaptionCueIndex]?.text || "Untitled cue"}`}</span></div>
      <div ref={waveformRef} className="lesson-audio-waveform-track" role="slider" tabIndex={0} aria-label="Narration waveform seek" aria-valuemin={0} aria-valuemax={Math.round(timelineDurationMs)} aria-valuenow={Math.round(currentMs)} aria-valuetext={`${formatWaveformTimestamp(currentMs)} of ${formatWaveformTimestamp(audioDurationMs)}`} aria-orientation="horizontal" onPointerDown={event => {
        if (event.button !== 0 && event.pointerType === "mouse") return;
        draggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        seek(event.clientX);
      }} onPointerMove={event => { if (draggingRef.current) seek(event.clientX); }}
      onPointerUp={event => { draggingRef.current = false; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerCancel={() => { draggingRef.current = false; }}
      onKeyDown={event => {
        const audio = audioRef.current;
        if (!audio) return;
        const next = waveformKeyboardSeek(audio.currentTime, audio.duration || 0, event.key);
        if (next === null) return;
        event.preventDefault();
        audio.currentTime = next;
        setCurrentMs(next * 1000);
      }}>
        <span className="lesson-audio-waveform-data" style={{ width: audioWidthPct + "%" }}>{peaks.map((peak, index) => <span key={index} className="lesson-audio-waveform-bar" style={{ height: Math.max(3, (peak.max - peak.min) * 100) + "%" }} />)}</span>
        {segments.map(segment => <span key={segment.index} className={"lesson-audio-caption-region" + (activeCaptionCueIndex === segment.index ? " is-active" : "")} style={{ left: segment.leftPct + "%", width: segment.widthPct + "%" }} title={segment.text || "Caption cue"} />)}
        <span className="lesson-audio-waveform-playhead" style={{ left: playheadPct + "%" }} />
      </div>
      {activeCaptionCueIndex !== null && <span className="lesson-audio-sr-only" aria-live="polite" aria-atomic="true">Playing caption cue {activeCaptionCueIndex + 1}: {captions[activeCaptionCueIndex]?.text || "Untitled cue"}</span>}
      {segments.length > 0 && <ol className="lesson-audio-caption-timings" aria-label="Caption cue timings">{segments.map(segment => <li key={segment.index} className={activeCaptionCueIndex === segment.index ? "is-active" : undefined}><button type="button" aria-current={activeCaptionCueIndex === segment.index ? "true" : undefined} onClick={() => { const audio = audioRef.current; if (!audio) return; const position = captionCueSeekMs(segment.startMs, audioDurationMs); audio.currentTime = position / 1000; setCurrentMs(position); }} aria-label={`Seek to caption cue ${segment.index + 1}, ${formatWaveformTimestamp(segment.startMs)}`}><span>{segment.text || `Caption cue ${segment.index + 1}`}</span><time>{formatWaveformTimestamp(segment.startMs)}–{formatWaveformTimestamp(segment.endMs)}</time></button></li>)}</ol>}
      <small className="muted">Audio {Math.round(audioDurationMs)} ms · Scene {sceneDurationMs} ms · Shared timeline {Math.round(timelineDurationMs)} ms. Click or drag to seek; the empty tail after shorter audio is not seekable.</small>
    </>}
  </section>;
}
