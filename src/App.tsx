import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMicPitch, type PitchSample } from "./audio/useMicPitch";
import { DEFAULT_SENSITIVITY, type Sensitivity } from "./pitch/sensitivity";
import { sargamDevanagari, westernName } from "./pitch/notes";
import { saMidi } from "./practice/exercises";
import { CentsMeter } from "./ui/CentsMeter";
import { PitchCanvas } from "./ui/PitchCanvas";
import { ExercisePanel } from "./ui/ExercisePanel";
import { MelodyPanel } from "./ui/MelodyPanel";

const SENSITIVITY_KEY = "singing-tutor.sensitivity";
const SA_KEY = "singing-tutor.sa";

type Mode = "live" | "exercise" | "melody";
type SaOctave = 3 | 4 | 5;
interface SaSetting {
  pitchClass: number;
  octave: SaOctave;
}

const MODES = [
  { id: "live", label: "Live" },
  { id: "exercise", label: "Exercises" },
  { id: "melody", label: "Melody" },
] as const;

const OCTAVE_OPTIONS: readonly { value: SaOctave; label: string }[] = [
  { value: 3, label: "Lower" },
  { value: 4, label: "Middle" },
  { value: 5, label: "Higher" },
];

const clampPercent = (value: number) => Math.max(0, Math.min(100, value));

function loadSensitivity(): Sensitivity {
  try {
    const saved = JSON.parse(localStorage.getItem(SENSITIVITY_KEY) ?? "null");
    if (
      typeof saved?.level === "number" &&
      typeof saved?.tolerance === "number" &&
      Number.isFinite(saved.level) &&
      Number.isFinite(saved.tolerance)
    ) {
      return {
        level: clampPercent(saved.level),
        tolerance: clampPercent(saved.tolerance),
      };
    }
  } catch {
    // ignore corrupt or unavailable storage
  }
  return DEFAULT_SENSITIVITY;
}

function loadSa(): SaSetting {
  try {
    const saved = JSON.parse(localStorage.getItem(SA_KEY) ?? "null");
    if (
      typeof saved?.pitchClass === "number" &&
      Number.isInteger(saved.pitchClass) &&
      saved.pitchClass >= 0 &&
      saved.pitchClass <= 11 &&
      (saved.octave === 3 || saved.octave === 4 || saved.octave === 5)
    ) {
      return { pitchClass: saved.pitchClass, octave: saved.octave };
    }
  } catch {
    // ignore corrupt or unavailable storage
  }
  return { pitchClass: 0, octave: 4 };
}

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#d6ae55" />
      <path
        d="M5 16c2.5 0 2.5-7 5-7s2.5 14 5 14 2.5-14 5-14 2.5 7 7 7"
        fill="none"
        stroke="#1c1606"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function App() {
  const [mode, setMode] = useState<Mode>("live");
  const [sa, setSa] = useState<SaSetting>(loadSa);
  const [sensitivity, setSensitivity] = useState<Sensitivity>(loadSensitivity);
  const [targetMidi, setTargetMidi] = useState<number | null>(null);
  const sampleListenersRef = useRef<Set<(sample: PitchSample) => void>>(new Set());
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleSample = useCallback((sample: PitchSample) => {
    for (const listener of sampleListenersRef.current) listener(sample);
  }, []);

  const subscribeSample = useCallback((listener: (sample: PitchSample) => void) => {
    sampleListenersRef.current.add(listener);
    return () => {
      sampleListenersRef.current.delete(listener);
    };
  }, []);

  const { status, note, history, start, stop } = useMicPitch(
    sa.pitchClass,
    sensitivity,
    handleSample,
  );

  const saMidiValue = saMidi(sa.pitchClass, sa.octave);
  const running = status === "running";

  useEffect(() => {
    if (!running) setTargetMidi(null);
  }, [running]);

  const updateSensitivity = (patch: Partial<Sensitivity>) => {
    const next: Sensitivity = {
      level: clampPercent(patch.level ?? sensitivity.level),
      tolerance: clampPercent(patch.tolerance ?? sensitivity.tolerance),
    };
    setSensitivity(next);
    try {
      localStorage.setItem(SENSITIVITY_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable: the setting just won't persist
    }
  };

  const updateSa = (patch: Partial<SaSetting>) => {
    const next: SaSetting = {
      pitchClass: patch.pitchClass ?? sa.pitchClass,
      octave: patch.octave ?? sa.octave,
    };
    setSa(next);
    try {
      localStorage.setItem(SA_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable: the setting just won't persist
    }
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    setTargetMidi(null);
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % MODES.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + MODES.length) % MODES.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = MODES.length - 1;
    else return;
    event.preventDefault();
    const next = MODES[nextIndex];
    if (!next) return;
    changeMode(next.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const swara = note ? sargamDevanagari(note.semitonesAboveSa) : null;
  const announcement = note
    ? `${note.sargam}, ${note.western}${note.octave}`
    : status === "running"
      ? "Listening"
      : status === "requesting"
        ? "Waiting for microphone permission"
        : status === "denied"
          ? "Microphone unavailable"
          : "Microphone off";

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Logo />
          <h1>Singing Tutor</h1>
        </div>
        {running ? (
          <button className="btn ghost" onClick={stop}>
            Stop mic
          </button>
        ) : (
          <button className="btn primary" onClick={start} disabled={status === "requesting"}>
            {status === "requesting" ? "Waiting for mic…" : "Start singing"}
          </button>
        )}
      </header>

      {status === "denied" && (
        <div className="notice" role="alert">
          <div>
            <strong>Can't reach the microphone</strong>
            <p>
              Allow microphone access for this site in your browser settings and check that a mic is
              connected. On a phone the page must be opened over https.
            </p>
          </div>
          <button className="btn ghost" onClick={start}>
            Try again
          </button>
        </div>
      )}

      <nav className="mode-nav" aria-label="Practice mode">
        <div className="tabs" role="tablist" aria-label="Practice mode">
          {MODES.map((item, index) => (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              id={`tab-${item.id}`}
              role="tab"
              aria-selected={mode === item.id}
              aria-controls="mode-panel"
              tabIndex={mode === item.id ? 0 : -1}
              className={`tab${mode === item.id ? " on" : ""}`}
              onClick={() => changeMode(item.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      <main className="layout">
        <div className="side">
          <section className="panel now">
            <div className="readout">
              {swara && note ? (
                <>
                  <div className="swara">
                    <span>{swara.letter}</span>
                    {swara.variant && (
                      <sup className="variant" title={swara.variant}>
                        {swara.variant === "komal" ? "♭" : "♯"}
                      </sup>
                    )}
                  </div>
                  <div className="latin">
                    <span className="latin-sargam">{note.sargam}</span>
                    <span className="dot" />
                    <span>
                      {note.western}
                      <span className="octave">{note.octave}</span>
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="swara idle">{running ? "–" : "सा"}</div>
                  <div className="latin muted">{running ? "Listening…" : "Ready"}</div>
                </>
              )}
            </div>
            <CentsMeter cents={note ? note.cents : null} />
          </section>

          <div
            id="mode-panel"
            role="tabpanel"
            aria-labelledby={`tab-${mode}`}
            className="mode-panel"
          >
            {mode === "exercise" && (
              <ExercisePanel
                saPitchClass={sa.pitchClass}
                saMidi={saMidiValue}
                running={running}
                subscribeSample={subscribeSample}
                onTargetMidi={setTargetMidi}
              />
            )}
            {mode === "melody" && (
              <MelodyPanel
                saPitchClass={sa.pitchClass}
                saMidi={saMidiValue}
                running={running}
                subscribeSample={subscribeSample}
                onTargetMidi={setTargetMidi}
              />
            )}
          </div>

          <section className="panel settings" aria-label="Settings">
            <fieldset>
              <legend>Sa</legend>
              <p className="help">Your base note. Every swara is placed relative to it.</p>
              <div className="sa-grid">
                {Array.from({ length: 12 }, (_, pc) => (
                  <label key={pc} className={pc === sa.pitchClass ? "chip on" : "chip"}>
                    <input
                      type="radio"
                      name="sa"
                      checked={pc === sa.pitchClass}
                      onChange={() => updateSa({ pitchClass: pc })}
                    />
                    {westernName(pc)}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Sa octave</legend>
              <p className="help">
                How high Sa sits for exercises and melodies. Lower suits deeper voices, higher
                suits lighter ones.
              </p>
              <div className="segmented">
                {OCTAVE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className={option.value === sa.octave ? "seg on" : "seg"}
                  >
                    <input
                      type="radio"
                      name="sa-octave"
                      checked={option.value === sa.octave}
                      onChange={() => updateSa({ octave: option.value })}
                    />
                    <span className="seg-num">{option.value}</span>
                    <span className="seg-word">{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <details open>
              <summary>Mic tuning</summary>
              <div className="sliders">
                <label>
                  <span className="slider-title">
                    <span>Quiet-voice sensitivity</span>
                    <span className="hint">Higher hears softer singing</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sensitivity.level}
                    onChange={(e) => updateSensitivity({ level: Number(e.target.value) })}
                  />
                </label>
                <label>
                  <span className="slider-title">
                    <span>Pitch tolerance</span>
                    <span className="hint">Higher accepts rougher notes, with more false hits</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sensitivity.tolerance}
                    onChange={(e) => updateSensitivity({ tolerance: Number(e.target.value) })}
                  />
                </label>
              </div>
            </details>
          </section>
        </div>

        <section className="panel graph">
          <PitchCanvas history={history} saPitchClass={sa.pitchClass} targetMidi={targetMidi} />
          {!running && (
            <div className="graph-empty">
              <p>
                {status === "requesting"
                  ? "Waiting for microphone permission…"
                  : "Press Start singing, then hold a steady note."}
              </p>
            </div>
          )}
        </section>
      </main>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <footer className="footer">Audio stays on your device. Nothing is uploaded.</footer>
    </div>
  );
}
