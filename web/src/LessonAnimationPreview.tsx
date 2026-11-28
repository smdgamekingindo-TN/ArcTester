import { useEffect, useMemo, useRef, useState } from "react";
import { getSceneAnimationState, type TimelineAction } from "./lessonAnimation";

type PreviewScene = {
  durationMs: number;
  onScreenText?: string;
  timeline?: TimelineAction[];
  visual?: { items?: string[]; steps?: string[]; equation?: string };
};

type Props = { scene: PreviewScene; sceneNumber: number };

function formatTime(value: number) {
  return (value / 1000).toFixed(1) + "s";
}

export default function LessonAnimationPreview({ scene, sceneNumber }: Props) {
  const duration = Math.max(1, Number(scene.durationMs) || 1);
  const items = useMemo(() => scene.visual?.items ?? [], [scene.visual?.items]);
  const steps = useMemo(() => scene.visual?.steps ?? [], [scene.visual?.steps]);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frameRef = useRef<number | null>(null);
  const previousFrameRef = useRef<number | null>(null);
  const currentTimeRef = useRef(0);

  useEffect(() => {
    currentTimeRef.current = 0;
    setTimeMs(0);
    setPlaying(false);
  }, [scene]);

  useEffect(() => {
    if (!playing) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      previousFrameRef.current = null;
      return;
    }
    const tick = (timestamp: number) => {
      const previous = previousFrameRef.current ?? timestamp;
      const next = Math.min(duration, currentTimeRef.current + timestamp - previous);
      previousFrameRef.current = timestamp;
      currentTimeRef.current = next;
      setTimeMs(next);
      if (next >= duration) {
        setPlaying(false);
        frameRef.current = null;
        previousFrameRef.current = null;
        return;
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      previousFrameRef.current = null;
    };
  }, [playing, duration]);

  const animation = getSceneAnimationState({
    durationMs: duration,
    timeline: scene.timeline,
    visual: { items, steps },
  }, timeMs);

  return <section className="lesson-animation-preview" aria-label={`Scene ${sceneNumber} animation preview`}>
    <div className="lesson-animation-preview-head">
      <div><strong>Animation preview</strong><small>{formatTime(timeMs)} / {formatTime(duration)}</small></div>
      <div className="lesson-animation-preview-controls">
        <button type="button" className="button button-secondary" onClick={() => { currentTimeRef.current = 0; setTimeMs(0); setPlaying(false); }}>Reset</button>
        <button type="button" className="button button-primary" onClick={() => { if (timeMs >= duration) { currentTimeRef.current = 0; setTimeMs(0); } setPlaying(value => !value); }}>{playing ? "Pause" : timeMs >= duration ? "Replay" : "Play"}</button>
      </div>
    </div>
    <input className="lesson-animation-preview-scrubber" aria-label={`Scene ${sceneNumber} preview timeline`} type="range" min={0} max={duration} step={10} value={Math.min(timeMs, duration)} onChange={event => { const next = Number(event.target.value); currentTimeRef.current = next; setTimeMs(next); setPlaying(false); }}/>
    <div className="lesson-animation-preview-stage">
      {scene.onScreenText && <strong className={animation.emphasizeText ? "is-emphasized" : ""}>{scene.onScreenText}</strong>}
      {scene.visual?.equation && <div className="lesson-animation-preview-equation">{scene.visual.equation}</div>}
      {items.length > 0 && <div className="lesson-animation-preview-items">{items.map((item, index) => {
        const motion = animation.itemMotion[index];
        return <div key={index} className={`lesson-animation-preview-item${animation.highlightedItems.has(index) ? " is-highlighted" : ""}`} style={{ opacity: animation.visibleItems.has(index) ? motion.opacity : 0, transform: `translate(${motion.x}px, ${motion.y}px) scale(${motion.scale}) rotate(${motion.rotationDeg}deg)` }}>{item}</div>;
      })}</div>}
      {steps.length > 0 && <ol className="lesson-animation-preview-steps">{steps.map((step, index) => <li key={index} className={animation.visibleSteps.has(index) ? "is-visible" : ""}>{step}</li>)}</ol>}
      {!scene.onScreenText && !scene.visual?.equation && !items.length && !steps.length && <p className="muted">Add on-screen text, diagram items, an equation, or steps to preview this scene.</p>}
    </div>
    <div className="lesson-animation-preview-foot"><span>{scene.timeline?.length ?? 0} timeline cues</span><span>{playing ? "Playing" : "Scrub or press play"}</span></div>
  </section>;
}
