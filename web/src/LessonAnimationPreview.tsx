import { useEffect, useMemo, useRef, useState } from "react";
import { getSceneAnimationState, type SceneTransition, type TimelineAction } from "./lessonAnimation";
import { duplicateTimelineCue, moveTimelineCue, removeTimelineCue, sortTimelineCues, updateTimelineCue } from "./lessonTimelineEditor";
import "./LessonAnimationPreview.css";

type PreviewScene = {
  durationMs: number;
  onScreenText?: string;
  timeline?: TimelineAction[];
  visual?: { items?: string[]; steps?: string[]; equation?: string; connections?: { from: string; to: string; label?: string }[] };
};

type TrackProperty = "move_item" | "scale_item" | "rotate_item" | "fade_item" | "camera_transform";
type Props = {
  scene: PreviewScene;
  sceneNumber: number;
  onTimelineChange: (timeline: TimelineAction[]) => void;
};

function formatTime(value: number) {
  return (value / 1000).toFixed(1) + "s";
}

export default function LessonAnimationPreview({ scene, sceneNumber, onTimelineChange }: Props) {
  const duration = Math.max(1, Number(scene.durationMs) || 1);
  const items = useMemo(() => scene.visual?.items ?? [], [scene.visual?.items]);
  const steps = useMemo(() => scene.visual?.steps ?? [], [scene.visual?.steps]);
  const connections = useMemo(() => scene.visual?.connections ?? [], [scene.visual?.connections]);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedItem, setSelectedItem] = useState(0);
  const [selectedConnection, setSelectedConnection] = useState(0);
  const [selectedTransition, setSelectedTransition] = useState<SceneTransition>("fade");
  const [trackProperty, setTrackProperty] = useState<TrackProperty>("move_item");
  const [moveAxis, setMoveAxis] = useState<"x" | "y">("x");
  const [cameraAxis, setCameraAxis] = useState<"x" | "y" | "scale">("scale");
  const [trackValue, setTrackValue] = useState(100);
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

  const animation = getSceneAnimationState({
    durationMs: duration,
    timeline: scene.timeline,
    visual: { items, steps, connections },
  }, timeMs);
  const selectedMotion = animation.itemMotion[selectedItem];
  const currentTrackValue = trackProperty === "camera_transform"
    ? cameraAxis === "x" ? animation.camera.x : cameraAxis === "y" ? animation.camera.y : animation.camera.scale
    : selectedMotion
    ? trackProperty === "move_item"
      ? moveAxis === "x" ? selectedMotion.x : selectedMotion.y
      : trackProperty === "scale_item" ? selectedMotion.scale
      : trackProperty === "rotate_item" ? selectedMotion.rotationDeg
      : selectedMotion.opacity
    : 0;

  function addKeyframe() {
    if (trackProperty !== "camera_transform" && (!items.length || selectedItem < 0 || selectedItem >= items.length)) return;
    const numeric = Number(trackValue);
    if (!Number.isFinite(numeric)) return;
    const action: TimelineAction = trackProperty === "camera_transform"
      ? {
        atMs: Math.max(0, Math.min(duration - 1, Math.round(timeMs))),
        durationMs: 600,
        easing: "ease_in_out",
        action: "camera_transform",
        [cameraAxis]: cameraAxis === "scale" ? Math.max(0.5, Math.min(3, numeric)) : numeric,
      }
      : {
        atMs: Math.max(0, Math.min(duration - 1, Math.round(timeMs))),
        durationMs: 600,
        easing: "ease_in_out",
        action: trackProperty,
        targetIndex: selectedItem,
        ...(trackProperty === "move_item" ? { [moveAxis]: numeric } : {}),
        ...(trackProperty === "scale_item" ? { scale: numeric } : {}),
        ...(trackProperty === "rotate_item" ? { rotationDeg: numeric } : {}),
        ...(trackProperty === "fade_item" ? { opacity: Math.max(0, Math.min(1, numeric)) } : {}),
      };
    onTimelineChange(sortTimelineCues([...(scene.timeline ?? []), action]));
  }

  function addSceneTransitionCue() {
    const action: TimelineAction = {
      atMs: Math.max(0, Math.min(duration - 1, Math.round(timeMs))),
      durationMs: 700,
      easing: "ease_in_out",
      action: "scene_transition",
      transition: selectedTransition,
    };
    onTimelineChange(sortTimelineCues([...(scene.timeline ?? []), action]));
  }

  function addPathDrawCue() {
    if (!connections.length || selectedConnection < 0 || selectedConnection >= connections.length) return;
    const action: TimelineAction = {
      atMs: Math.max(0, Math.min(duration - 1, Math.round(timeMs))),
      durationMs: 1000,
      easing: "ease_in_out",
      action: "draw_connection",
      targetIndex: selectedConnection,
    };
    onTimelineChange(sortTimelineCues([...(scene.timeline ?? []), action]));
  }

  function removeKeyframe(targetIndex: number) {
    onTimelineChange(removeTimelineCue(scene.timeline ?? [], targetIndex));
  }

  function moveKeyframeTime(targetIndex: number, nextTime: number) {
    onTimelineChange(moveTimelineCue(scene.timeline ?? [], targetIndex, nextTime, duration));
  }

  function updateKeyframeSettings(targetIndex: number, patch: Partial<Pick<TimelineAction, "durationMs" | "easing">>) {
    onTimelineChange(updateTimelineCue(scene.timeline ?? [], targetIndex, patch));
  }

  const propertyLabel = trackProperty === "camera_transform" ? `Camera ${cameraAxis === "scale" ? "zoom" : cameraAxis.toUpperCase()}`
    : trackProperty === "move_item" ? `Position ${moveAxis.toUpperCase()}`
    : trackProperty === "scale_item" ? "Scale"
    : trackProperty === "rotate_item" ? "Rotation"
    : "Opacity";

  return <section className="lesson-animation-preview" aria-label={`Scene ${sceneNumber} animation preview`}>
    <div className="lesson-animation-preview-head">
      <div><strong>Animation preview</strong><small>{formatTime(timeMs)} / {formatTime(duration)}</small></div>
      <div className="lesson-animation-preview-controls">
        <button type="button" className="button button-secondary" onClick={() => { currentTimeRef.current = 0; setTimeMs(0); setPlaying(false); }}>Reset</button>
        <button type="button" className="button button-primary" onClick={() => { if (timeMs >= duration) { currentTimeRef.current = 0; setTimeMs(0); } setPlaying(value => !value); }}>{playing ? "Pause" : timeMs >= duration ? "Replay" : "Play"}</button>
      </div>
    </div>
    <input className="lesson-animation-preview-scrubber" aria-label={`Scene ${sceneNumber} preview timeline`} type="range" min={0} max={duration} step={10} value={Math.min(timeMs, duration)} onChange={event => { const next = Number(event.target.value); currentTimeRef.current = next; setTimeMs(next); setPlaying(false); }}/>
    <div className="lesson-animation-preview-stage" style={{ opacity: animation.sceneTransition.opacity, transform: `translate(${animation.camera.x + animation.sceneTransition.x}px, ${animation.camera.y + animation.sceneTransition.y}px) scale(${animation.camera.scale * animation.sceneTransition.scale})`, transformOrigin: "center center" }}>
      {scene.onScreenText && <strong className={animation.emphasizeText ? "is-emphasized" : ""}>{scene.onScreenText}</strong>}
      {scene.visual?.equation && <div className="lesson-animation-preview-equation">{scene.visual.equation}</div>}
      {(items.length > 0 || connections.length > 0) && <div className="lesson-animation-preview-diagram" >{items.length > 0 && <div className="lesson-animation-preview-items">{items.map((item, index) => {
        const motion = animation.itemMotion[index];
        return <button type="button" key={index} aria-pressed={selectedItem === index} aria-label={`Select object ${index + 1}: ${item}`} className={`lesson-animation-preview-item${animation.highlightedItems.has(index) ? " is-highlighted" : ""}${selectedItem === index ? " is-selected" : ""}`} style={{ opacity: animation.visibleItems.has(index) ? motion.opacity : 0, borderRadius: `${motion.borderRadius}px`, transform: `translate(${motion.x}px, ${motion.y}px) scale(${motion.scale * motion.pulseScale}) rotate(${motion.rotationDeg}deg)` }} onClick={() => setSelectedItem(index)}>{item}</button>;
      })}</div>}
      {connections.length > 0 && <ul className="lesson-animation-preview-connections">{connections.map((connection, index) => animation.visibleConnections.has(index) ? <li key={index} className={animation.highlightedConnections.has(index) ? "is-highlighted" : ""}><span>{connection.from} → {connection.to}{connection.label ? ` · ${connection.label}` : ""}</span><span className="lesson-animation-path-track" aria-label={`Path draw progress ${Math.round(animation.connectionDrawProgress[index] * 100)} percent`}><span style={{ width: `${animation.connectionDrawProgress[index] * 100}%` }} /></span></li> : null)}</ul>}</div>}
      {steps.length > 0 && <ol className="lesson-animation-preview-steps">{steps.map((step, index) => <li key={index} className={`${animation.visibleSteps.has(index) ? "is-visible" : ""}${animation.highlightedSteps.has(index) ? " is-highlighted" : ""}`}>{step}</li>)}</ol>}
      {!scene.onScreenText && !scene.visual?.equation && !items.length && !steps.length && !connections.length && <p className="muted">Add on-screen text, diagram items, connections, an equation, or steps to preview this scene.</p>}
    </div>
    <div className="lesson-animation-transition-controls">
      <label>Scene entrance transition<select aria-label={`Scene ${sceneNumber} entrance transition`} value={selectedTransition} onChange={event => setSelectedTransition(event.target.value as SceneTransition)}>
        <option value="fade">Fade</option><option value="slide_left">Slide from left</option><option value="slide_right">Slide from right</option><option value="slide_up">Slide from top</option><option value="slide_down">Slide from bottom</option><option value="zoom_in">Zoom in</option><option value="zoom_out">Zoom out</option>
      </select></label>
      <button type="button" className="button button-secondary" onClick={addSceneTransitionCue}>Add entrance transition at playhead</button>
    </div>
    {connections.length > 0 && <div className="lesson-animation-path-controls">
      <label>Connection<select aria-label={`Scene ${sceneNumber} selected connection`} value={selectedConnection} onChange={event => setSelectedConnection(Number(event.target.value))}>{connections.map((connection, index) => <option key={index} value={index}>{index + 1}. {connection.from} → {connection.to}</option>)}</select></label>
      <button type="button" className="button button-secondary" onClick={addPathDrawCue}>Add path-draw cue at playhead</button>
    </div>}
    {items.length > 0 && <div className="lesson-animation-track-editor">
      <div className="lesson-animation-track-heading"><strong>Object tracks</strong><small>{items.length} selectable objects · {scene.timeline?.length ?? 0} keyframes/cues</small></div><div className="lesson-animation-multitrack" aria-label={`Scene ${sceneNumber} multi-track timeline`}>
        <div className="lesson-animation-multitrack-ruler"><span>0s</span><span>{formatTime(duration / 2)}</span><span>{formatTime(duration)}</span></div>
        {Array.from(new Set((scene.timeline ?? []).map(action => `${action.targetIndex === undefined ? "Scene" : (action.action === "reveal_step" || action.action === "highlight_step") ? `Step ${action.targetIndex + 1}` : `Object ${action.targetIndex + 1}`} · ${action.action}`))).map(track => {
          const cues = (scene.timeline ?? []).map((action, timelineIndex) => ({ action, timelineIndex })).filter(({ action }) => `${action.targetIndex === undefined ? "Scene" : (action.action === "reveal_step" || action.action === "highlight_step") ? `Step ${action.targetIndex + 1}` : `Object ${action.targetIndex + 1}`} · ${action.action}` === track);
          return <div className="lesson-animation-multitrack-row" key={track}>
            <span title={track}>{track}</span>
            <div className="lesson-animation-multitrack-lane">{cues.map(({ action, timelineIndex }) => <span key={timelineIndex} className="lesson-animation-multitrack-cue" title={`${action.action} at ${formatTime(action.atMs)}`} style={{ left: `${Math.min(100, Math.max(0, action.atMs / duration * 100))}%`, width: `${Math.max(1.5, Math.min(100 - action.atMs / duration * 100, (action.durationMs ?? 600) / duration * 100))}%` }} />)}</div>
          </div>;
        })}
        {!scene.timeline?.length && <small className="muted">Add cues to populate the multi-track timeline.</small>}
      </div>
      <div className="lesson-animation-track-controls">
        {trackProperty !== "camera_transform" && <label>Selected object<select aria-label={`Scene ${sceneNumber} selected object`} value={selectedItem} onChange={event => setSelectedItem(Number(event.target.value))}>{items.map((item, index) => <option key={index} value={index}>{index + 1}. {item}</option>)}</select></label>}
        <label>Track property<select aria-label={`Scene ${sceneNumber} track property`} value={trackProperty} onChange={event => { const next = event.target.value as TrackProperty; setTrackProperty(next); if (next === "camera_transform") { setCameraAxis("scale"); setTrackValue(1); } }}><option value="move_item">Position</option><option value="scale_item">Scale</option><option value="rotate_item">Rotation</option><option value="fade_item">Opacity</option><option value="camera_transform">Camera</option></select></label>
        {trackProperty === "camera_transform" && <label>Camera property<select aria-label={`Scene ${sceneNumber} camera property`} value={cameraAxis} onChange={event => { const next = event.target.value as "x" | "y" | "scale"; setCameraAxis(next); setTrackValue(next === "scale" ? 1 : 0); }}><option value="scale">Zoom</option><option value="x">Pan X</option><option value="y">Pan Y</option></select></label>}
        {trackProperty === "move_item" && <label>Position axis<select aria-label={`Scene ${sceneNumber} position axis`} value={moveAxis} onChange={event => setMoveAxis(event.target.value as "x" | "y")}><option value="x">X</option><option value="y">Y</option></select></label>}
        <label>Keyframe value<input aria-label={`Scene ${sceneNumber} keyframe value`} type="number" step="0.1" value={trackValue} onChange={event => setTrackValue(Number(event.target.value))}/></label>
        <button type="button" className="button button-secondary" onClick={addKeyframe}>Add keyframe at playhead</button>
      </div>
      <p className="muted" aria-live="polite">Current {propertyLabel.toLowerCase()} at {formatTime(timeMs)}: {Number(currentTrackValue.toFixed(2))}</p>
      <div className="lesson-animation-track-list" aria-label={`Scene ${sceneNumber} keyframe list`}>
        {(scene.timeline ?? []).map((action, timelineIndex) => ({ action, timelineIndex })).filter(({ action }) => trackProperty === "camera_transform" ? action.action === "camera_transform" : action.targetIndex === selectedItem && ["move_item","scale_item","rotate_item","fade_item","morph_item"].includes(action.action)).map(({ action, timelineIndex }, index) => <div className="lesson-animation-track-row" key={`${action.action}-${timelineIndex}`}>
          <div className="lesson-animation-track-row-heading"><span>{action.action.replace("_item","")} · {formatTime(action.atMs)}</span><strong>{action.action === "move_item" ? `x ${action.x ?? 0}, y ${action.y ?? 0}` : action.action === "scale_item" ? action.scale : action.action === "rotate_item" ? `${action.rotationDeg ?? 0}°` : action.action === "morph_item" ? action.shape : action.action === "camera_transform" ? `x ${action.x ?? 0}, y ${action.y ?? 0}, zoom ${action.scale ?? 1}×` : action.opacity}</strong></div>
          <label className="lesson-animation-keyframe-time">Cue time
            <input type="range" min={0} max={Math.max(0, duration - 1)} step={10} value={Math.min(action.atMs, duration - 1)} aria-label={`Move keyframe ${index + 1} for ${trackProperty === "camera_transform" ? "camera" : `object ${selectedItem + 1}`}`} onChange={event => moveKeyframeTime(timelineIndex, Number(event.target.value))}/>
          </label>
          <div className="lesson-animation-keyframe-settings">
            <label>Duration (ms)
              <input type="number" min={100} max={10000} step={50} value={action.durationMs ?? 600} aria-label={`Duration for keyframe ${index + 1}`} onChange={event => {
                const next = Number(event.target.value);
                if (Number.isFinite(next)) updateKeyframeSettings(timelineIndex, { durationMs: Math.max(100, Math.min(10000, Math.round(next))) });
              }}/>
            </label>
            <label>Easing
              <select aria-label={`Easing for keyframe ${index + 1}`} value={action.easing ?? "linear"} onChange={event => updateKeyframeSettings(timelineIndex, { easing: event.target.value as TimelineAction["easing"] })}>
                <option value="linear">Linear</option><option value="ease_in">Ease in</option><option value="ease_out">Ease out</option><option value="ease_in_out">Ease in/out</option>
              </select>
            </label>
          </div>
          <div className="lesson-animation-keyframe-actions">
            <button type="button" className="button button-secondary" aria-label={`Duplicate keyframe ${index + 1} for ${trackProperty === "camera_transform" ? "camera" : `object ${selectedItem + 1}`}`} onClick={() => onTimelineChange(duplicateTimelineCue(scene.timeline ?? [], timelineIndex, duration))}>Duplicate</button>
            <button type="button" className="button button-danger" aria-label={`Remove keyframe ${index + 1} for ${trackProperty === "camera_transform" ? "camera" : `object ${selectedItem + 1}`}`} onClick={() => removeKeyframe(timelineIndex)}>Remove</button>
          </div>
        </div>)}
        {!((scene.timeline ?? []).some(action => trackProperty === "camera_transform" ? action.action === "camera_transform" : action.targetIndex === selectedItem && ["move_item","scale_item","rotate_item","fade_item"].includes(action.action))) && <small className="muted">No keyframes for this track yet.</small>}
      </div>
    </div>}
    <div className="lesson-animation-preview-foot"><span>{scene.timeline?.length ?? 0} timeline cues</span><span>{playing ? "Playing" : "Scrub or press play"}</span></div>
  </section>;
}
