import { ON_PITCH_CENTS, SCORE_RANGE_CENTS } from "../practice/scoring";

const TICKS = Array.from({ length: 11 }, (_, i) => (i - 5) * 10);

export function CentsMeter({ cents }: { cents: number | null }) {
  const clamped = cents === null ? 0 : Math.max(-SCORE_RANGE_CENTS, Math.min(SCORE_RANGE_CENTS, cents));
  const inTune = cents !== null && Math.abs(cents) <= ON_PITCH_CENTS;
  const state = cents === null ? "idle" : inTune ? "good" : "off";
  const rounded = cents === null ? null : Math.round(cents);

  let value = "\u00a0";
  let label = "No pitch";
  if (rounded !== null) {
    if (inTune) {
      value = "On pitch";
      label = "On pitch";
    } else if (Math.abs(rounded) > SCORE_RANGE_CENTS) {
      value = rounded > 0 ? "Too high" : "Too low";
      label = rounded > 0 ? "Too high" : "Too low";
    } else {
      value = `${rounded > 0 ? "+" : ""}${rounded} cents`;
      label = `${Math.abs(rounded)} cents ${rounded > 0 ? "sharp" : "flat"}`;
    }
  }

  return (
    <div className={`meter ${state}`} role="img" aria-label={label}>
      <div className="meter-track" aria-hidden="true">
        <span className="meter-zone" />
        {TICKS.map((t) => (
          <span key={t} className={`tick${t === 0 ? " centre" : ""}`} style={{ left: `${50 + t}%` }} />
        ))}
        <span className="needle" style={{ left: `${50 + clamped}%` }} />
      </div>
      <div className="meter-caption" aria-hidden="true">
        <span>Flat</span>
        <span className="meter-value">{value}</span>
        <span>Sharp</span>
      </div>
    </div>
  );
}
