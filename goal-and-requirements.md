---
id: singing-tutor-goal
type: goal-and-requirements
status: active
title: Singing Tutor
---

# Singing Tutor

A personal web app that listens to me sing and tells me whether I'm on pitch.

## Overview

A browser app that takes microphone input, detects the note I'm singing, and compares it with a target note or melody. It gives guided practice with immediate pitch feedback, replacing guesswork when practicing alone.

## Problem

I'm a beginner singer. I'm Indian, and I play basic guitar (I can play chords from online tabs). I don't know which lessons to take or how to practice. When I sing alone I can't tell whether I'm on pitch, so I can't tell whether practice is helping.

## Capabilities

- **Note and scale exercises**: the app plays a target note or scale, I sing it back, and I see whether I was sharp, flat, or on pitch.
- **Song melody practice**: I follow a song's melody line and see how closely my pitch tracks it.

- **Sargam note labels**: notes are shown in Indian sargam (Sa Re Ga Ma Pa Dha Ni) alongside Western names (C D E…), in exercises and melody practice. Sa is movable: I set it to any pitch to suit my vocal range, and sargam labels follow it.

Live pitch detection from the microphone underlies all of these, and is not a separate feature. It shows the detected note (sargam and Western), a sharp/flat cents meter, and a scrolling pitch line; it shows "listening…" when no steady pitch is heard.

## Tech Notes

- Web app built with Vite, React and TypeScript; pitch detection runs in the browser via the Web Audio API with the microphone.
