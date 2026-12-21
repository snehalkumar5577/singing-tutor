import { describe, expect, it } from "vitest";
import {
  ATTEMPTS_PER_KEY,
  HISTORY_STORAGE_KEY,
  loadHistory,
  recordAttempt,
  saveHistory,
  summarizeAttempts,
  type PracticeAttempt,
  type PracticeHistory,
} from "./history";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key: string): string | null {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
  };
}

function attempt(at: number, accuracy: number, sungNotes = 1, totalNotes = 1): PracticeAttempt {
  return { at, accuracy, sungNotes, totalNotes };
}

describe("history persistence", () => {
  it("exposes the storage key and per-key cap", () => {
    expect(HISTORY_STORAGE_KEY).toBe("singing-tutor.history");
    expect(ATTEMPTS_PER_KEY).toBe(8);
  });

  it("round-trips a history through storage", () => {
    const storage = fakeStorage();
    const history: PracticeHistory = {
      "note:sa": [attempt(1000, 82.5, 1, 1), attempt(2000, 100, 1, 1)],
      "melody:twinkle": [attempt(3000, 71.25, 10, 14)],
    };
    saveHistory(history, storage);
    expect(loadHistory(storage)).toEqual(history);
  });

  it("returns an empty history when storage is missing or has no entry", () => {
    expect(loadHistory(null)).toEqual({});
    expect(loadHistory(fakeStorage())).toEqual({});
  });

  it("returns an empty history for corrupt JSON or non-object payloads", () => {
    expect(loadHistory(fakeStorage({ [HISTORY_STORAGE_KEY]: "{not json" }))).toEqual({});
    expect(loadHistory(fakeStorage({ [HISTORY_STORAGE_KEY]: "null" }))).toEqual({});
    expect(loadHistory(fakeStorage({ [HISTORY_STORAGE_KEY]: "[]" }))).toEqual({});
    expect(loadHistory(fakeStorage({ [HISTORY_STORAGE_KEY]: "42" }))).toEqual({});
  });

  it("drops malformed keys and entries while keeping valid ones", () => {
    const payload = {
      good: [attempt(100, 90, 2, 3), attempt(200, 80, 1, 3)],
      notArray: { at: 1, accuracy: 1, sungNotes: 1, totalNotes: 1 },
      allBad: ["nope", null, { at: 1 }, [1, 2]],
      mixed: [
        attempt(300, 60, 1, 2),
        null,
        "string",
        [1, 2],
        { at: "x", accuracy: 50, sungNotes: 1, totalNotes: 1 },
        { at: 400, accuracy: Number.POSITIVE_INFINITY, sungNotes: 1, totalNotes: 1 },
        { at: 500, accuracy: 50, sungNotes: 1.5, totalNotes: 2 },
        { at: 600, accuracy: 50, sungNotes: 1, totalNotes: 2.5 },
        { at: 700, accuracy: 50, sungNotes: "1", totalNotes: 2 },
        { at: 800, accuracy: 50, sungNotes: 1, totalNotes: 2 },
      ],
    };
    const storage = fakeStorage({ [HISTORY_STORAGE_KEY]: JSON.stringify(payload) });
    expect(loadHistory(storage)).toEqual({
      good: [attempt(100, 90, 2, 3), attempt(200, 80, 1, 3)],
      mixed: [attempt(300, 60, 1, 2), attempt(800, 50, 1, 2)],
    });
  });

  it("never throws when storage access fails", () => {
    const throwing = {
      getItem(): string | null {
        throw new Error("denied");
      },
      setItem(): void {
        throw new Error("quota");
      },
    };
    expect(loadHistory(throwing)).toEqual({});
    expect(() => saveHistory({}, throwing)).not.toThrow();
  });

  it("does not round stored values", () => {
    const storage = fakeStorage();
    const history = { key: [attempt(123.456, 87.654, 3, 4)] };
    saveHistory(history, storage);
    expect(loadHistory(storage)).toEqual(history);
  });
});

describe("recordAttempt", () => {
  it("returns a new history object without mutating the input", () => {
    const original: PracticeHistory = { key: [attempt(1, 50)] };
    const next = recordAttempt(original, "key", attempt(2, 75));
    expect(next).not.toBe(original);
    expect(next.key).not.toBe(original.key);
    expect(original).toEqual({ key: [attempt(1, 50)] });
    expect(next).toEqual({ key: [attempt(1, 50), attempt(2, 75)] });
  });

  it("adds a new key without touching existing keys", () => {
    const original: PracticeHistory = { a: [attempt(1, 50)] };
    const next = recordAttempt(original, "b", attempt(2, 75));
    expect(next).toEqual({ a: [attempt(1, 50)], b: [attempt(2, 75)] });
    expect(original).toEqual({ a: [attempt(1, 50)] });
  });

  it("trims the oldest attempts beyond the per-key cap", () => {
    let history: PracticeHistory = {};
    for (let i = 0; i < ATTEMPTS_PER_KEY + 3; i += 1) {
      history = recordAttempt(history, "key", attempt(i, i));
    }
    const stored = history.key;
    expect(stored).toHaveLength(ATTEMPTS_PER_KEY);
    expect(stored[0]).toEqual(attempt(3, 3));
    expect(stored[stored.length - 1]).toEqual(attempt(ATTEMPTS_PER_KEY + 2, ATTEMPTS_PER_KEY + 2));
  });
});

describe("summarizeAttempts", () => {
  it("returns zeros and nulls for missing or empty attempts", () => {
    expect(summarizeAttempts(undefined)).toEqual({
      count: 0,
      best: null,
      average: null,
      latest: null,
    });
    expect(summarizeAttempts([])).toEqual({
      count: 0,
      best: null,
      average: null,
      latest: null,
    });
  });

  it("computes count, rounded best, average and latest", () => {
    const attempts = [attempt(1, 60.4), attempt(2, 82.6), attempt(3, 70.2)];
    expect(summarizeAttempts(attempts)).toEqual({
      count: 3,
      best: 83,
      average: 71,
      latest: 70,
    });
  });

  it("handles a single attempt", () => {
    expect(summarizeAttempts([attempt(1, 77.8)])).toEqual({
      count: 1,
      best: 78,
      average: 78,
      latest: 78,
    });
  });
});
