import { memo, useEffect, useRef, type MutableRefObject } from "react";
import { HISTORY_SECONDS, type HistoryPoint } from "../audio/useMicPitch";
import { SHUDDHA_OFFSETS, mod12, sargamDevanagari, westernName } from "../pitch/notes";

// The visible window spans this many semitones and follows the singer's pitch.
const SPAN = 24;
// Pitch may roam this far from the window centre before the window scrolls.
const DEAD_ZONE = 6;
const GUTTER = 68;
// Keeps the outermost labels from being clipped at the top and bottom edge.
const PAD = 24;
// Reduced-motion cadence: redraw while running at ~10 fps instead of 60.
const REDUCED_MOTION_INTERVAL_MS = 100;

type Rgb = readonly [number, number, number];

const FALLBACK = {
  ground: [10, 32, 37],
  line: [29, 64, 71],
  label: [134, 165, 165],
  brass: [214, 174, 85],
  trace: [236, 235, 226],
  good: [111, 212, 160],
} as const satisfies Record<string, Rgb>;

function parseColor(value: string): Rgb | null {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].replace(/./g, "$&$&") : hex[1];
    return [
      parseInt(digits.slice(0, 2), 16),
      parseInt(digits.slice(2, 4), 16),
      parseInt(digits.slice(4, 6), 16),
    ];
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function withAlpha(value: string, fallback: Rgb, alpha: number): string {
  const [r, g, b] = parseColor(value) ?? fallback;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function readTheme() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  const ground = read("--panel-deep", "#0a2025");
  const line = read("--border", "#1d4047");
  const label = read("--muted", "#86a5a5");
  const brass = read("--brass", "#d6ae55");
  const trace = read("--text", "#ecebe2");
  const good = read("--good", "#6fd4a0");
  return {
    ground,
    line,
    label,
    brass,
    trace,
    band: withAlpha(good, FALLBACK.good, 0.09),
    targetBand: withAlpha(brass, FALLBACK.brass, 0.12),
    traceUnderlay: withAlpha(trace, FALLBACK.trace, 0.2),
  };
}

interface Props {
  history: MutableRefObject<HistoryPoint[]>;
  saPitchClass: number;
  saMidi: number;
  targetMidi?: number | null;
  running?: boolean;
}

function PitchCanvasComponent({
  history,
  saPitchClass,
  saMidi,
  targetMidi = null,
  running = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Window centre survives effect restarts (target changes must not reset it).
  const centerRef = useRef(saMidi);
  const prevSaMidiRef = useRef(saMidi);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const colors = readTheme();

    if (prevSaMidiRef.current !== saMidi) {
      prevSaMidiRef.current = saMidi;
      centerRef.current = saMidi;
    }

    let width = 0;
    let height = 0;
    let dpr = 1;

    const applySize = (w: number, h: number) => {
      width = w;
      height = h;
      dpr = window.devicePixelRatio || 1;
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
    };

    const draw = () => {
      if (width <= 0 || height <= 0) return;
      const plotWidth = width - GUTTER;
      if (plotWidth <= 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const points = history.current;
      let latest: number | null = null;
      for (let i = points.length - 1; i >= 0; i--) {
        const midi = points[i].midi;
        if (midi !== null) {
          latest = midi;
          break;
        }
      }

      let center = centerRef.current;
      if (!running) {
        center = saMidi;
      } else if (latest !== null) {
        if (Math.abs(latest - center) > DEAD_ZONE) {
          const edge = center + Math.sign(latest - center) * DEAD_ZONE;
          center += (latest - edge) * 0.1;
        }
      } else if (targetMidi !== null && Math.abs(targetMidi - center) > 0.01) {
        // No recent pitch: ease toward the current target so it stays visible.
        center += (targetMidi - center) * 0.08;
      }
      centerRef.current = center;

      const low = center - SPAN / 2;
      const y = (midi: number) => height - PAD - ((midi - low) / SPAN) * (height - 2 * PAD);

      ctx.fillStyle = colors.ground;
      ctx.fillRect(0, 0, width, height);
      ctx.textBaseline = "middle";

      // Highlight the row of the note being sung.
      const lastPoint = points[points.length - 1];
      const current = lastPoint ? lastPoint.midi : null;
      if (current !== null) {
        const row = Math.round(current);
        ctx.fillStyle = colors.band;
        ctx.fillRect(GUTTER, y(row + 0.5), plotWidth, y(row - 0.5) - y(row + 0.5));
      }

      // All twelve semitones get a row: shuddha swaras strong, komal/tivra faint.
      for (let midi = Math.floor(low) - 1; midi <= Math.ceil(low + SPAN) + 1; midi++) {
        const fromSa = mod12(midi - saPitchClass);
        const isSa = fromSa === 0;
        const isShuddha = SHUDDHA_OFFSETS.includes(fromSa);
        const rowY = Math.round(y(midi)) + 0.5;

        ctx.strokeStyle = isSa ? colors.brass : colors.line;
        ctx.globalAlpha = isSa ? 0.75 : isShuddha ? 1 : 0.45;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(GUTTER, rowY);
        ctx.lineTo(width, rowY);
        ctx.stroke();

        const labelY = y(midi);
        if (labelY < 14 || labelY > height - 14) {
          ctx.globalAlpha = 1;
          continue;
        }

        const devanagari = sargamDevanagari(fromSa);
        const variant =
          devanagari.variant === "komal" ? "♭" : devanagari.variant === "tivra" ? "♯" : "";
        const labelColor = isSa ? colors.brass : colors.label;
        ctx.fillStyle = labelColor;
        ctx.globalAlpha = isShuddha ? 1 : 0.88;
        ctx.textAlign = "left";
        if (isShuddha) {
          ctx.font = '18px "Tiro Devanagari Hindi", serif';
          ctx.fillText(devanagari.letter, 14, labelY);
        } else {
          ctx.font = '15px "Tiro Devanagari Hindi", serif';
          ctx.fillText(devanagari.letter, 14, labelY);
          if (variant) {
            const letterWidth = ctx.measureText(devanagari.letter).width;
            ctx.font = '10px "Instrument Sans", sans-serif';
            ctx.fillText(variant, 14 + letterWidth + 2, labelY - 5);
          }
        }
        ctx.fillStyle = labelColor;
        ctx.textAlign = "right";
        ctx.font = isShuddha
          ? '12px "Instrument Sans", sans-serif'
          : '11px "Instrument Sans", sans-serif';
        ctx.fillText(westernName(midi), GUTTER - 12, labelY);
        ctx.globalAlpha = 1;
      }

      // Subtle target line with a small in-tune band.
      if (targetMidi !== null) {
        const ty = y(targetMidi);
        ctx.fillStyle = colors.targetBand;
        ctx.fillRect(
          GUTTER,
          y(targetMidi + 0.5),
          plotWidth,
          y(targetMidi - 0.5) - y(targetMidi + 0.5),
        );
        ctx.save();
        ctx.strokeStyle = colors.brass;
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
      const x = (t: number) => GUTTER + (1 - (now - t) / HISTORY_SECONDS) * plotWidth;
      let lastX = 0;
      let lastY = 0;
      let hasLast = false;

      const tracePath = () => {
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < points.length; i++) {
          const point = points[i];
          if (point.midi === null) {
            pen = false;
            continue;
          }
          const px = x(point.time);
          const py = y(point.midi);
          if (pen) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
          pen = true;
          lastX = px;
          lastY = py;
          hasLast = true;
        }
        return pen;
      };

      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      // Soft underlay replaces shadowBlur, which is costly on mobile canvas.
      ctx.strokeStyle = colors.traceUnderlay;
      ctx.lineWidth = 8;
      tracePath();
      ctx.stroke();

      ctx.strokeStyle = colors.trace;
      ctx.lineWidth = 3;
      const endsWithPitch = tracePath();
      ctx.stroke();

      if (hasLast && endsWithPitch) {
        ctx.fillStyle = colors.trace;
        ctx.beginPath();
        ctx.arc(lastX, lastY, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    applySize(canvas.clientWidth, canvas.clientHeight);

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    const onMotionChange = () => {
      reducedMotion = motionQuery.matches;
    };
    motionQuery.addEventListener("change", onMotionChange);

    let raf = 0;
    let timer = 0;
    let disposed = false;

    function tick() {
      if (disposed) return;
      draw();
      schedule();
    }

    function schedule() {
      if (disposed || !running) return;
      if (reducedMotion) timer = window.setTimeout(tick, REDUCED_MOTION_INTERVAL_MS);
      else raf = requestAnimationFrame(tick);
    }

    if (running) schedule();
    else draw();

    // Idle graphs are static; redraw once the webfonts are ready so labels use Tiro.
    document.fonts?.ready.then(() => {
      if (!disposed) draw();
    });

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            const entry = entries[entries.length - 1];
            if (!entry) return;
            applySize(entry.contentRect.width, entry.contentRect.height);
            if (!running) draw();
          })
        : null;
    resizeObserver?.observe(canvas);

    const onWindowResize = () => {
      applySize(canvas.clientWidth, canvas.clientHeight);
      if (!running) draw();
    };
    window.addEventListener("resize", onWindowResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", onWindowResize);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, [history, saPitchClass, saMidi, targetMidi, running]);

  return (
    <canvas
      ref={canvasRef}
      className="pitch-canvas"
      role="img"
      aria-label="Scrolling pitch graph. Solid line is your voice; dashed brass line is the target note; green band is in tune."
    />
  );
}

export const PitchCanvas = memo(PitchCanvasComponent);
