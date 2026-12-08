import { useState } from "react";
import { useMicPitch } from "./audio/useMicPitch";
import { DEFAULT_SENSITIVITY, type Sensitivity } from "./pitch/sensitivity";
import { sargamDevanagari, westernName } from "./pitch/notes";
import { CentsMeter } from "./ui/CentsMeter";
import { PitchCanvas } from "./ui/PitchCanvas";

const STORAGE_KEY = "singing-tutor.sensitivity";

function loadSensitivity(): Sensitivity {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof saved?.level === "number" && typeof saved?.tolerance === "number") return saved;
  } catch {
    // ignore corrupt or unavailable storage
  }
  return DEFAULT_SENSITIVITY;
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
  const [sa, setSa] = useState(0);
  const [sensitivity, setSensitivity] = useState<Sensitivity>(loadSensitivity);
  const { status, note, history, start, stop } = useMicPitch(sa, sensitivity);

  const updateSensitivity = (patch: Partial<Sensitivity>) => {
    const next = { ...sensitivity, ...patch };
    setSensitivity(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable: the setting just won't persist
    }
  };

  const swara = note ? sargamDevanagari(note.semitonesAboveSa) : null;
  const running = status === "running";

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Logo />
          <h1>Singing Tutor</h1>
        </div>
        {running ? (
          <button className="btn ghost" onClick={stop}>
            Stop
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

      <main className="layout">
        <div className="side">
        <section className="panel now" aria-live="polite">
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

        <section className="panel settings">
          <fieldset>
            <legend>Sa</legend>
            <p className="help">Your base note. Every swara is placed relative to it.</p>
            <div className="sa-grid">
              {Array.from({ length: 12 }, (_, pc) => (
                <label key={pc} className={pc === sa ? "chip on" : "chip"}>
                  <input type="radio" name="sa" checked={pc === sa} onChange={() => setSa(pc)} />
                  {westernName(pc)}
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
          <PitchCanvas history={history} saPitchClass={sa} />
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
    </div>
  );
}
