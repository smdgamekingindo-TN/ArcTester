import { useEffect, useMemo, useRef, useState } from "react";
import { getSceneAnimationState, type TimelineAction } from "./lessonAnimation";

type PreviewScene = {
  durationMs: number;
  onScreenText?: string;
  timeline?: TimelineAction[];
  visual?: { items?: string[]; steps?: string[]; equation?: string };
};

type Props = { scene: PreviewScene; sceneNumber: number; onTimelineChange: (timeline: TimelineAction[]) => void };

function formatTime(value: number) {
  return (value / 1000).toFixed(1) + "s";
}

export default function LessonAnimationPreview({ scene, sceneNumber, onTimelineChange }: Props) {
  const duration = Math.max(1, Number(scene.durationMs) || 1);
  const items = useMemo(() => scene.visual?.items ?? [], [scene.visual?.items]);
  const steps = useMemo(() => scene.visual?.steps ?? [], [scene.visual?.steps]);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);\n  const [selectedItem, setSelectedItem] = useState(0);\n  const [trackProperty, setTrackProperty] = useState<"move_item" | "scale_item" | "rotate_item" | "fade_item">("move_item");\n  const [trackValue, setTrackValue] = useState(100);
  const frameRef = useRef<number | null>(null);
  const previousFrameRef = useRef<number | null>(null);
  const currentTimeRef = useRef(0);

  useEffect(() => {
    currentTimeRef.current = 0;
    setTimeMs(0);
    setPlaying(false);
  }, [sceneNumber]);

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

  function addKeyframe() {
    if (!items.length || selectedItem < 0 || selectedItem >= items.length) return;
    const numeric = Number(trackValue);
    if (!Number.isFinite(numeric)) return;
    const action: TimelineAction = {
      atMs: Math.max(0, Math.min(duration - 1, Math.round(timeMs))),
      durationMs: 600,
      easing: "ease_in_out",
      action: trackProperty,
      targetIndex: selectedItem,
      ...(trackProperty === "move_item" ? { x: numeric, y: 0 } : {}),
      ...(trackProperty === "scale_item" ? { scale: numeric } : {}),
      ...(trackProperty === "rotate_item" ? { rotationDeg: numeric } : {}),
      ...(trackProperty === "fade_item" ? { opacity: Math.max(0, Math.min(1, numeric)) } : {}),
    };
    onTimelineChange([...(scene.timeline ?? []), action].sort((a, b) => a.atMs - b.atMs));
  }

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
    {items.length > 0 && <div className="lesson-animation-track-editor">
      <div className="lesson-animation-track-heading"><strong>Object tracks</strong><small>{items.length} selectable objects · {scene.timeline?.length ?? 0} keyframes/cues</small></div>
      <div className="lesson-animation-track-controls">
        <label>Selected object<select aria-label={`Scene ${sceneNumber} selected object`} value={selectedItem} onChange={event => setSelectedItem(Number(event.target.value))}>{items.map((item, index) => <option key={index} value={index}>{index + 1}. {item}</option>)}</select></label>
        <label>Track property<select aria-label={`Scene ${sceneNumber} track property`} value={trackProperty} onChange={event => setTrackProperty(event.target.value as typeof trackProperty)}><option value="move_item">Position X</option><option value="scale_item">Scale</option><option value="rotate_item">Rotation</option><option value="fade_item">Opacity</option></select></label>
        <label>Keyframe value<input aria-label={`Scene ${sceneNumber} keyframe value`} type="number" step="0.1" value={trackValue} onChange={event => setTrackValue(Number(event.target.value))}/></label>
        <button type="button" className="button button-secondary" onClick={addKeyframe}>Add keyframe at playhead</button>
      </div>
      <div className="lesson-animation-track-list" aria-label={`Scene ${sceneNumber} keyframe list`}>
        {(scene.timeline ?? []).filter(action => action.targetIndex === selectedItem && ["move_item","scale_item","rotate_item","fade_item"].includes(action.action)).map((action, index) => <div className="lesson-animation-track-row" key={`${action.action}-${action.atMs}-${index}`}><span>{action.action.replace("_item","")} · {formatTime(action.atMs)}</span><strong>{action.action === "move_item" ? `x ${action.x ?? 0}, y ${action.y ?? 0}` : action.action === "scale_item" ? action.scale : action.action === "rotate_item" ? `${action.rotationDeg ?? 0}°` : action.opacity}</strong><button type="button" className="button button-danger" aria-label={`Remove keyframe ${index + 1} for object ${selectedItem + 1}`} onClick={() => onTimelineChange((scene.timeline ?? []).filter(candidate => candidate !== action))}>Remove</button></div>)}
        {!((scene.timeline ?? []).some(action => action.targetIndex === selectedItem && ["move_item","scale_item","rotate_item","fade_item"].includes(action.action))) && <small className="muted">No property keyframes for this object yet.</small>}
      </div>
    </div>}
    <div className="lesson-animation-preview-foot"><span>{scene.timeline?.length ?? 0} timeline cues</span><span>{playing ? "Playing" : "Scrub or press play"}</span></div>
  </section>;
}
