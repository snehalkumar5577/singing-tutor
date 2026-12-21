export interface PracticeAttempt {
  at: number;
  accuracy: number;
  sungNotes: number;
  totalNotes: number;
}

export type PracticeHistory = Record<string, PracticeAttempt[]>;

export const HISTORY_STORAGE_KEY = "singing-tutor.history";
export const ATTEMPTS_PER_KEY = 8;

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

function parseAttempt(value: unknown): PracticeAttempt | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { at, accuracy, sungNotes, totalNotes } = value as Record<string, unknown>;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  if (typeof accuracy !== "number" || !Number.isFinite(accuracy)) return null;
  if (typeof sungNotes !== "number" || !Number.isInteger(sungNotes)) return null;
  if (typeof totalNotes !== "number" || !Number.isInteger(totalNotes)) return null;
  return { at, accuracy, sungNotes, totalNotes };
}

export function loadHistory(
  storage: ReadableStorage | null = typeof localStorage === "undefined" ? null : localStorage,
): PracticeHistory {
  if (storage === null) return {};
  let raw: string | null;
  try {
    raw = storage.getItem(HISTORY_STORAGE_KEY);
  } catch {
    return {};
  }
  if (raw === null) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};

  const history: PracticeHistory = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!Array.isArray(value)) continue;
    const attempts: PracticeAttempt[] = [];
    for (const entry of value) {
      const attempt = parseAttempt(entry);
      if (attempt !== null) attempts.push(attempt);
    }
    if (attempts.length > 0) history[key] = attempts;
  }
  return history;
}

export function saveHistory(
  history: PracticeHistory,
  storage: WritableStorage | null = typeof localStorage === "undefined" ? null : localStorage,
): void {
  if (storage === null) return;
  try {
    storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Storage may be unavailable or full; history is best-effort.
  }
}

export function recordAttempt(
  history: PracticeHistory,
  key: string,
  attempt: PracticeAttempt,
): PracticeHistory {
  const existing = history[key] ?? [];
  const next = [...existing, attempt].slice(-ATTEMPTS_PER_KEY);
  return { ...history, [key]: next };
}

export function summarizeAttempts(attempts: readonly PracticeAttempt[] | undefined): {
  count: number;
  best: number | null;
  average: number | null;
  latest: number | null;
} {
  if (attempts === undefined || attempts.length === 0) {
    return { count: 0, best: null, average: null, latest: null };
  }
  let best = attempts[0].accuracy;
  let total = 0;
  for (const attempt of attempts) {
    if (attempt.accuracy > best) best = attempt.accuracy;
    total += attempt.accuracy;
  }
  return {
    count: attempts.length,
    best: Math.round(best),
    average: Math.round(total / attempts.length),
    latest: Math.round(attempts[attempts.length - 1].accuracy),
  };
}
