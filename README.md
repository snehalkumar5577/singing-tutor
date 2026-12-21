# Singing Tutor

A browser-based singing tutor that listens to you sing through the microphone and tells you whether you are on pitch. It is a client-only app: audio is processed in the browser and never leaves your device.

**Live app:** https://snehalkumar5577.github.io/singing-tutor/

## Features

- **Live pitch detection** with sargam (Sa Re Ga Ma Pa Dha Ni) and Western (C D E…) note labels, a cents meter, and a scrolling pitch graph.
- **Note and scale exercises** that play a target note or scale, listen to you sing it back, and score how closely you matched.
- **Melody practice** with five bundled public-domain melodies, including Bilawal palte and Bhupali, showing how closely your pitch follows the tune.
- **Teacherly results** with per-note cents and overall pitch direction after exercises and melodies.
- **Practice history** of recent sessions saved locally on your device only.
- **Movable Sa and octave** so sargam labels and exercises fit your vocal range.
- **Reference tone playback** synthesized in the browser with no audio assets, plus audible count-in ticks for melody practice.
- **Mic tuning** controls for mic sensitivity and note tolerance, plus persistent settings.
- **Privacy:** microphone audio stays on your device; there is no backend, account, or upload.

## Tech stack

Vite 8, React 19, TypeScript 7, and Vitest 5, using the Web Audio API for pitch detection on an own YIN implementation. Fonts are bundled locally so the app works offline.

## Local development

Requires Node 24 (see `.nvmrc`).

```sh
npm ci
npm run dev
npm test
npm run typecheck
npm run build
npm run preview
```

## Deployment

The app is deployed to GitHub Pages by GitHub Actions (`.github/workflows/deploy.yml`). In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**. Pushing to `main` or manually dispatching the workflow builds, typechecks, and tests the app, then uploads `dist` and deploys it to the `github-pages` environment. The build's base path is derived automatically from the Pages `base_path` output via `BASE_PATH`, so no repository-specific path is hardcoded. Pull requests run CI (`.github/workflows/ci.yml`) without deploying.

Microphone access requires a secure context: it works on the HTTPS Pages URL and on `localhost`, but not over plain HTTP on another host.

## Development skills

Curated project-local UI/UX, mobile, and accessibility skills live in [`.omp/skills/`](.omp/skills/README.md), with upstream licenses kept.

## Architecture

- [`architecture.md`](architecture.md) — design decisions, pitch pipeline, and invariants.
- [`goal-and-requirements.md`](goal-and-requirements.md) — product intent and capabilities.
