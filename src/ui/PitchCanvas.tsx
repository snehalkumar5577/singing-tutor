import { useEffect, useRef, type MutableRefObject } from "react";
import { HISTORY_SECONDS, type HistoryPoint } from "../audio/useMicPitch";
import { SHUDDHA_OFFSETS, mod12, sargamDevanagari, westernName } from "../pitch/notes";

// The visible window spans this many semitones and follows the singer's pitch.
const SPAN = 24;
// Pitch may roam this far from the window centre before the window scrolls.
const DEAD_ZONE = 6;
const INITIAL_CENTER = 60; // C4
const GUTTER = 68;
// Keeps the outermost labels from being clipped at the top and bottom edge.
const PAD = 24;

const COLORS = {
  ground: "#0a2025",
  line: "#1d4047",
  label: "#86a5a5",
  brass: "#d6ae55",
  trace: "#f1eee2",
  band: "rgba(111, 212, 160, 0.09)",
};

interface Props {
  history: MutableRefObject<HistoryPoint[]>;
  saPitchClass: number;
  targetMidi?: number | null;
}

export function PitchCanvas({ history, saPitchClass, targetMidi = null }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetMidiRef = useRef<number | null>(targetMidi);
  targetMidiRef.current = targetMidi;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let center = INITIAL_CENTER;
    let raf = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      let latest: number | null = null;
      for (let i = history.current.length - 1; i >= 0; i--) {
        const midi = history.current[i].midi;
        if (midi !== null) {
          latest = midi;
          break;
        }
      }
      const target = targetMidiRef.current;
      if (latest !== null) {
        if (Math.abs(latest - center) > DEAD_ZONE) {
          const edge = center + Math.sign(latest - center) * DEAD_ZONE;
          center += (latest - edge) * 0.1;
        }
      } else if (target !== null && Math.abs(target - center) > 0.01) {
        // No recent pitch: ease toward the current target so it stays visible.
        center += (target - center) * 0.08;
      }
      const low = center - SPAN / 2;
      const y = (midi: number) => height - PAD - ((midi - low) / SPAN) * (height - 2 * PAD);

      ctx.fillStyle = COLORS.ground;
      ctx.fillRect(0, 0, width, height);
      ctx.textBaseline = "middle";

      // Highlight the row of the note being sung.
      const lastPoint = history.current[history.current.length - 1];
      const current = lastPoint ? lastPoint.midi : null;
      if (current !== null) {
        const row = Math.round(current);
        ctx.fillStyle = COLORS.band;
        ctx.fillRect(GUTTER, y(row + 0.5), width - GUTTER, y(row - 0.5) - y(row + 0.5));
      }

      // Only the seven swaras get a line; komal/tivra notes sit between them.
      for (let midi = Math.floor(low) - 1; midi <= Math.ceil(low + SPAN) + 1; midi++) {
        const fromSa = mod12(midi - saPitchClass);
        if (!SHUDDHA_OFFSETS.includes(fromSa)) continue;
        const isSa = fromSa === 0;
        ctx.strokeStyle = isSa ? COLORS.brass : COLORS.line;
        ctx.globalAlpha = isSa ? 0.75 : 1;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(GUTTER, Math.round(y(midi)) + 0.5);
        ctx.lineTo(width, Math.round(y(midi)) + 0.5);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = isSa ? COLORS.brass : COLORS.label;
        ctx.font = '17px "Tiro Devanagari Hindi", serif';
        ctx.textAlign = "left";
        ctx.fillText(sargamDevanagari(fromSa).letter, 14, y(midi));
        ctx.font = '11px "Instrument Sans", sans-serif';
        ctx.textAlign = "right";
        ctx.fillText(westernName(midi), GUTTER - 12, y(midi));
      }

      // Subtle target line with a small in-tune band.
      if (target !== null) {
        const ty = y(target);
        ctx.fillStyle = "rgba(214, 174, 85, 0.12)";
        ctx.fillRect(GUTTER, y(target + 0.5), width - GUTTER, y(target - 0.5) - y(target + 0.5));
        ctx.save();
        ctx.strokeStyle = COLORS.brass;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(GUTTER, ty);
        ctx.lineTo(width, ty);
        ctx.stroke();
        ctx.restore();
      }

      const now = performance.now() / 1000;
      const x = (t: number) => GUTTER + (1 - (now - t) / HISTORY_SECONDS) * (width - GUTTER);
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = COLORS.trace;
      ctx.shadowColor = "rgba(244, 239, 224, 0.45)";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      let pen = false;
      let last: { x: number; y: number } | null = null;
      for (const p of history.current) {
        if (p.midi === null) {
          pen = false;
          continue;
        }
        const px = x(p.time);
        const py = y(p.midi);
        if (pen) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
        pen = true;
        last = { x: px, y: py };
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (last && pen) {
        ctx.fillStyle = COLORS.trace;
        ctx.beginPath();
        ctx.arc(last.x, last.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [history, saPitchClass]);

  return (
    <canvas
      ref={canvasRef}
      className="pitch-canvas"
      role="img"
      aria-label="Pitch over the last few seconds"
    />
  );
}
