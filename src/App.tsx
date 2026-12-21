import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMicPitch, type MicStatus, type PitchSample } from "./audio/useMicPitch";
import { ReferencePlayer } from "./audio/referenceTone";
import { DEFAULT_SENSITIVITY, type Sensitivity } from "./pitch/sensitivity";
import { sargamDevanagari, westernName } from "./pitch/notes";
import { ALL_SWARAS, saMidi } from "./practice/exercises";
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

const MIC_STATUS_TEXT: Record<MicStatus, string> = {
  idle: "Mic off",
  requesting: "Waiting for mic…",
  blocked: "Tap to enable audio",
  denied: "Mic denied",
  running: "Listening…",
};

const GRAPH_HINT: Record<Exclude<MicStatus, "running">, string> = {
  idle: "Turn on the mic to see your pitch",
  requesting: "Waiting for mic…",
  blocked: "Tap to enable audio",
  denied: "Microphone off — allow access to see your pitch",
};

// Seven ascending bars: the shuddha swara ladder in the logo mark.
const LADDER_BARS = [7, 9, 11, 13, 15, 17, 19] as const;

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
      <rect className="logo-bg" width="32" height="32" rx="9" />
      {LADDER_BARS.map((height, index) => (
        <rect
          key={index}
          className="logo-bar"
          x={5 + index * 3.3}
          y={25.5 - height}
          width={2.2}
          height={height}
          rx={1.1}
        />
      ))}
    </svg>
  );
}

export function App() {
  const [mode, setMode] = useState<Mode>("live");
  const [sa, setSa] = useState<SaSetting>(loadSa);
  const [sensitivity, setSensitivity] = useState<Sensitivity>(loadSensitivity);
  const [targetMidi, setTargetMidi] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [showNoVoice, setShowNoVoice] = useState(false);
  const sampleListenersRef = useRef<Set<(sample: PitchSample) => void>>(new Set());
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const playerRef = useRef<ReferencePlayer | null>(null);
  const tuningRef = useRef<HTMLDetailsElement>(null);
  const sensitivitySaveRef = useRef<number | null>(null);
  const pendingSensitivityRef = useRef<Sensitivity | null>(null);

  const handleSample = useCallback((sample: PitchSample) => {
    for (const listener of sampleListenersRef.current) listener(sample);
  }, []);

  const subscribeSample = useCallback((listener: (sample: PitchSample) => void) => {
    sampleListenersRef.current.add(listener);
    return () => {
      sampleListenersRef.current.delete(listener);
    };
  }, []);

  const { status, note, history, start, stop, resume } = useMicPitch(
    sa.pitchClass,
    sensitivity,
    handleSample,
  );

  const saMidiValue = saMidi(sa.pitchClass, sa.octave);
  const saLabel = `${westernName(sa.pitchClass)}${sa.octave}`;
  const running = status === "running";
  const hasNote = note !== null;
  const needsHttpsHint = typeof window !== "undefined" && window.location.protocol !== "https:";

  useEffect(() => {
    if (!running) setTargetMidi(null);
  }, [running]);

  // Announce mic state transitions only; note chatter is handled separately below.
  useEffect(() => {
    if (status === "running") setAnnouncement("Listening");
    else if (status === "requesting") setAnnouncement("Waiting for microphone permission");
    else if (status === "blocked") setAnnouncement("Tap to enable audio");
    else if (status === "denied") setAnnouncement("Microphone unavailable");
    else setAnnouncement("Microphone off");
  }, [status]);

  const liveNoteKey =
    mode === "live" && status === "running" && note
      ? `${note.nearestMidi}:${note.semitonesAboveSa}`
      : null;
  const liveNoteText = note ? `${note.sargam}, ${note.western}${note.octave}` : "";

  // In Live mode announce a note only after it holds steady for ~800 ms.
  useEffect(() => {
    if (liveNoteKey === null || !liveNoteText) return;
    const timer = window.setTimeout(() => setAnnouncement(liveNoteText), 800);
    return () => window.clearTimeout(timer);
  }, [liveNoteKey, liveNoteText]);

  // Offer a recovery hint when the mic is listening but no voice arrives for ~3 s.
  useEffect(() => {
    if (status !== "running" || hasNote) {
      setShowNoVoice(false);
      return;
    }
    const timer = window.setTimeout(() => setShowNoVoice(true), 3000);
    return () => window.clearTimeout(timer);
  }, [status, hasNote]);

  useEffect(
    () => () => {
      playerRef.current?.close();
      playerRef.current = null;
      if (sensitivitySaveRef.current !== null) {
        window.clearTimeout(sensitivitySaveRef.current);
        sensitivitySaveRef.current = null;
      }
      const pending = pendingSensitivityRef.current;
      if (pending) {
        try {
          localStorage.setItem(SENSITIVITY_KEY, JSON.stringify(pending));
        } catch {
          // storage unavailable: the setting just won't persist
        }
      }
    },
    [],
  );

  const persistSensitivity = (next: Sensitivity) => {
    pendingSensitivityRef.current = next;
    if (sensitivitySaveRef.current !== null) return;
    sensitivitySaveRef.current = window.setTimeout(() => {
      sensitivitySaveRef.current = null;
      const pending = pendingSensitivityRef.current;
      if (!pending) return;
      pendingSensitivityRef.current = null;
      try {
        localStorage.setItem(SENSITIVITY_KEY, JSON.stringify(pending));
      } catch {
        // storage unavailable: the setting just won't persist
      }
    }, 200);
  };

  const updateSensitivity = (patch: Partial<Sensitivity>) => {
    const next: Sensitivity = {
      level: clampPercent(patch.level ?? sensitivity.level),
      tolerance: clampPercent(patch.tolerance ?? sensitivity.tolerance),
    };
    setSensitivity(next);
    persistSensitivity(next);
  };

  const updateSa = (patch: Partial<SaSetting>) => {
    const next: SaSetting = {
      pitchClass: patch.pitchClass ?? sa.pitchClass,
      octave: patch.octave ?? sa.octave,
    };
    setSa(next);
    setTargetMidi(null);
    try {
      localStorage.setItem(SA_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable: the setting just won't persist
    }
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    setTargetMidi(null);
    const label = MODES.find((item) => item.id === next)?.label ?? next;
    setAnnouncement(`${label} mode`);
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

  const toggleMic = () => {
    if (status === "running" || status === "requesting") stop();
    else if (status === "blocked") void resume();
    else void start();
  };

  const playSa = () => {
    if (!playerRef.current) playerRef.current = new ReferencePlayer();
    playerRef.current.playNote(saMidiValue, 1000);
  };

  const openMicTuning = () => {
    const details = tuningRef.current;
    if (!details) return;
    details.open = true;
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    details.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    details.querySelector("summary")?.focus({ preventScroll: true });
  };

  const micLabel =
    status === "running"
      ? "Stop mic"
      : status === "requesting"
        ? "Cancel"
        : status === "blocked"
          ? "Enable audio"
          : "Turn on mic";
  const micIsPrimary = status === "idle" || status === "blocked";

  const swara = note ? sargamDevanagari(note.semitonesAboveSa) : null;
  const statusText = MIC_STATUS_TEXT[status];
  const showYouSang = mode !== "live" && (running || note !== null);
  const meterCents = note
    ? mode === "live" || targetMidi === null
      ? note.cents
      : (note.midi - targetMidi) * 100
    : null;

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to practice
      </a>
      <header className="topbar">
        <div className="brand">
          <Logo />
          <h1>Singing Tutor</h1>
        </div>
        {status !== "denied" && (
          <button
            type="button"
            className={`btn ${micIsPrimary ? "primary" : "ghost"}`}
            onClick={toggleMic}
          >
            {micLabel}
          </button>
        )}
      </header>

      {status === "denied" && (
        <div className="notice" role="alert">
          <div>
            <strong>Can't reach the microphone</strong>
            <p>
              Allow microphone access for this site in your browser settings and check that a mic is
              connected.
              {needsHttpsHint ? " On a phone the page must be opened over https." : ""}
            </p>
          </div>
          <button type="button" className="btn ghost" onClick={() => void start()}>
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

      <main id="main" className="layout" tabIndex={-1}>
        <div className="side">
          <section className="panel now" aria-label="Your note">
            <div className="readout">
              {showYouSang && <span className="readout-label">You sang</span>}
              {swara && note ? (
                <>
                  <div className="swara">
                    <span lang="hi">{swara.letter}</span>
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
                  <div className="swara idle" lang={running ? undefined : "hi"}>
                    {running ? "–" : "सा"}
                  </div>
                  <div className="latin muted">{statusText}</div>
                </>
              )}
            </div>
            <CentsMeter cents={meterCents} />
            <div className="sa-current">
              <span>
                Sa = <strong>{saLabel}</strong>
              </span>
              <button type="button" className="btn ghost small" onClick={playSa}>
                Hear Sa
              </button>
            </div>
            {showNoVoice && status === "running" && (
              <div className="recovery">
                <p>No voice yet — sing louder or raise mic sensitivity</p>
                <button type="button" className="btn ghost small" onClick={openMicTuning}>
                  Open mic tuning
                </button>
              </div>
            )}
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

          <section className="panel settings" aria-labelledby="settings-title">
            <h2 id="settings-title" className="panel-title">
              Settings
            </h2>
            <fieldset>
              <legend>Sa</legend>
              <p className="help">Your base note. Every swara is placed relative to it.</p>
              <div className="sa-grid">
                {ALL_SWARAS.map((pc) => (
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
                    <span className="seg-word">
                      {`${westernName(sa.pitchClass)}${option.value} · ${option.label}`}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <details ref={tuningRef}>
              <summary>Mic tuning</summary>
              <div className="sliders">
                <p className="help">
                  Headphones help the mic hear only you, so reference tones and count-in ticks
                  aren't picked up.
                </p>
                <label>
                  <span className="slider-title">
                    <span>Mic sensitivity</span>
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
                    <span>Note tolerance</span>
                    <span className="hint">Higher accepts wider pitch errors</span>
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

        <section
          className="panel graph"
          aria-label="Pitch graph showing your voice against the target and in-tune band"
        >
          <PitchCanvas
            history={history}
            saPitchClass={sa.pitchClass}
            saMidi={saMidiValue}
            targetMidi={targetMidi}
            running={running}
          />
          <div className="graph-legend">
            <span className="graph-key">
              <span className="graph-swatch voice" aria-hidden="true" />
              Your voice
            </span>
            {targetMidi !== null && (
              <span className="graph-key">
                <span className="graph-swatch target" aria-hidden="true" />
                Target
              </span>
            )}
            <span className="graph-key">
              <span className="graph-swatch band" aria-hidden="true" />
              In tune
            </span>
          </div>
          {status !== "running" && <div className="graph-hint">{GRAPH_HINT[status]}</div>}
        </section>
      </main>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <footer className="footer">Audio stays on your device. Nothing is uploaded.</footer>
    </div>
  );
}
