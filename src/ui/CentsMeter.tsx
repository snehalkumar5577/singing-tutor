const TICKS = Array.from({ length: 11 }, (_, i) => (i - 5) * 10);

export function CentsMeter({ cents }: { cents: number | null }) {
  const clamped = cents === null ? 0 : Math.max(-50, Math.min(50, cents));
  const inTune = cents !== null && Math.abs(cents) <= 10;
  const state = cents === null ? "idle" : inTune ? "good" : "off";
  const rounded = cents === null ? null : Math.round(cents);

  return (
    <div className={`meter ${state}`} role="img" aria-label={rounded === null ? "No pitch" : `${rounded} cents`}>
      <div className="meter-track">
        <span className="meter-zone" />
        {TICKS.map((t) => (
          <span key={t} className={`tick${t === 0 ? " centre" : ""}`} style={{ left: `${50 + t}%` }} />
        ))}
        <span className="needle" style={{ left: `${50 + clamped}%` }} />
      </div>
      <div className="meter-caption">
        <span>Flat</span>
        <span className="meter-value">
          {rounded === null ? "\u00a0" : inTune ? "On pitch" : `${rounded > 0 ? "+" : ""}${rounded} cents`}
        </span>
        <span>Sharp</span>
      </div>
    </div>
  );
}
