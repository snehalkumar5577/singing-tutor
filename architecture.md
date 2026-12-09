---
id: singing-tutor-architecture
type: architecture-design
status: active
title: Singing Tutor Architecture
depends-on: [singing-tutor-goal]
---

# Singing Tutor Architecture

## Drivers

- Feedback must feel immediate, so audio is processed in the browser with no server round trip.
- It is a single-user personal tool, so there is no backend, account, or sync.
- Exercises and melody practice share one pitch signal, and each must be addable without touching the others.

## Decisions

- **Client-only web app.** All logic runs in the browser; the microphone is read through the Web Audio API. Built with Vite, React and TypeScript: React because several screens (exercises, melody practice, settings) will follow, while the pitch and note modules stay framework-free plain TypeScript.
- **Pitch detector is a standalone module.** It takes mic audio and emits a stream of `{frequency, note, cents offset, confidence}`. It knows nothing about exercises. Own YIN implementation (`src/pitch/yin.ts`), since a single voice is the only input. Frames without a clear pitch return null, which the UI shows as "listening…" after a short dropout tolerance.
- **Noise handling.** Mic audio is band-passed to the singing range (about 65 Hz–2 kHz) and browser auto-gain is on. A frame counts as singing only if its level exceeds an adaptive noise floor (`src/pitch/noiseFloor.ts`) by a margin, so quiet singing works in a quiet room and steady noise is ignored in a loud one. Two sliders let the user find their sweet spot, persisted in localStorage: quiet-voice sensitivity (lowers the level gate and margin) and pitch tolerance (loosens the YIN confidence threshold, at the cost of more false detections from noise). The mapping lives in `src/pitch/sensitivity.ts`. The old fixed silence threshold forced loud singing.
- **Octave stabilising.** The detector sometimes reads a held note an octave too high or too low, and the reading flips between them. A pitch tracker (`src/pitch/tracker.ts`) sits between the detector and note naming: a reading a whole octave from the held note is folded back to it, unless it persists for about 10 frames (the singer really changed octave). The first few frames of a note are voted on, and a pause of about 200 ms forgets the held note. The cost is a short delay on genuine octave leaps.
- **Note naming is a separate pure layer.** It maps a frequency to a note name and a sargam label, relative to Sa, which I can move to suit my vocal range. Western and sargam labels are both derived from the same pitch, so neither is stored.
- **Practice modes consume the pitch stream.** Note/scale exercises and song melody practice each compare the stream with a target (a note, a scale, or a timed melody line) and produce a pitch-accuracy result. Each mode renders its own feedback.
- **Reference playback.** Target notes are synthesized in the browser (oscillator), so no audio assets are needed.
- **Melodies are bundled data.** A melody is a list of notes with timings stored in the app, not parsed from audio.

```
mic → pitch detector → note naming → practice mode (exercise | melody) → feedback UI
                                           ↑
                      target (synth note / melody data)
```

## Look and feel

- Deep peacock-teal ground with brass reserved for Sa and the primary action; the swara is shown large in Devanagari (komal/tivra marked ♭/♯) with the Latin sargam and Western name beneath. Fonts are bundled locally (Tiro Devanagari Hindi, Instrument Sans) so the app works offline.
- Layout: on desktop a left column (current swara with cents meter, then Sa and mic tuning) beside a tall pitch graph; on phone the same panels stack. The graph draws a line only for the seven swaras and highlights the row being sung.
- Phone is a first-class target: single column, 44px touch targets, Sa chosen from a tap grid, canvas sized to its container at device pixel ratio. Microphone access on a phone needs the page served over https.

## Invariants

- The pitch detector has no dependency on any practice mode or UI.
- Audio never leaves the device.
- Accuracy is judged in cents against the target, never against rounded note names.

## Out of scope

- Server, accounts, and cloud storage.
- Polyphonic pitch detection.
