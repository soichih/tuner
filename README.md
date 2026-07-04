# Tuner

A browser-based **precision chromatic tuner** with a distinctive **quarter-tone
visualization**. It runs entirely client-side using the Web Audio API — no installs, no
server, and your audio never leaves your device.

Open the page, allow microphone access, and play a note.

## What makes this tuner different

Most web tuners show a single moving needle or a cents bar and call it a day. This one is
built around three ideas that make it more accurate and more *informative*:

### 1. Autocorrelation pitch detection (not FFT peak-picking)

Instead of taking the loudest FFT bin — which frequently locks onto a harmonic and reports
the wrong octave — it detects pitch in the **time domain** using a normalized
square-difference autocorrelation:

```
correlation(offset) = 1 - sqrt( mean( (buffer[i] - buffer[i + offset])² ) )
```

It searches lag offsets corresponding to ~60–1000 Hz and takes the strongest correlation
above a 0.9 confidence threshold. This tracks the **fundamental** reliably, even for
harmonically rich instruments like guitar and voice.

### 2. Sub-sample accuracy via parabolic interpolation

Raw autocorrelation resolution is limited by the sample rate (one integer lag = one discrete
frequency step). This tuner fits a **parabola** through the best correlation point and its two
neighbors to estimate the true peak *between* samples:

```
shift = (y₃ - y₁) / (2·(2·y₂ - y₁ - y₃))
frequency = sampleRate / (bestOffset + shift)
```

The result is far finer frequency resolution than the discrete lag grid alone — enough to
resolve the quarter-tone view below.

### 3. A quarter-tone "zoom" visualization (the signature feature)

Rather than an instantaneous needle, the main display is a **live, zoomed-in window centered
on the note you're playing** — spanning only ±0.4 semitone — with markers at **−1/4, center,
and +1/4 tone**. Within that window it plots a **fading 2-second trail** of every detected
pitch, where:

- **horizontal position** = how sharp/flat you are (quarter-tone scale),
- **height** = loudness in dB,
- **opacity** = recency (older samples fade out over 2 seconds).

So instead of one number, you see the **distribution and history** of your pitch: how stable
you are, which way you're drifting, and even vibrato — the kind of feedback that helps you
actually *improve* your intonation, and that supports microtonal / non-12-TET practice.

### Plus: consensus + hysteresis note-locking

Cheap tuners flicker between adjacent notes on noisy input. This one keeps a rolling window of
the last 5 detections and only displays a note with **strong consensus (≥3 of 5)**, using
hysteresis so it won't jump to a new note unless it's *very* confident (≥4 of 5) or the current
note was never stable. The readout stays rock-steady.

### Other details

- High-resolution analysis: `fftSize = 8192`, low `smoothingTimeConstant` (0.3) for
  responsiveness.
- RMS gate to ignore silence, and a live **dB level meter**.
- Equal-tempered reference **A4 = 440 Hz**; cents computed relative to the nearest note.
- **100% local & private** — all DSP runs in your browser; nothing is uploaded.

## How it works (pipeline)

```
getUserMedia(mic)
  → AudioContext → AnalyserNode (fftSize 8192)
  → per animation frame:
      getFloatTimeDomainData(buffer)
      → autocorrelation + parabolic interpolation → frequency
      → frequencyToNote() → nearest note + cents (A4 = 440)
      → consensus/hysteresis filter → stable note
      → SVG render of the fading quarter-tone history
```

## Run locally

Requires Node ≥ 18.

```sh
npm install
npm run dev      # http://localhost:5173
```

```sh
npm run build    # production build -> dist/
npm run preview  # preview the build
```

> **Microphone requires a secure context.** Browsers only grant `getUserMedia` over
> **HTTPS** or on **`localhost`**. The dev server and GitHub Pages both satisfy this.

## Deploy (GitHub Pages)

This repo includes a GitHub Actions workflow (`.github/workflows/deploy.yml`) that builds with
Vite and deploys to GitHub Pages on every push to `main`. In the repo settings, set
**Pages → Source → GitHub Actions**. The Vite `base` is `./` (relative), so it works from a
project subpath like `https://<user>.github.io/tuner/`.

## Tech

React + Vite, Web Audio API, inline SVG. No audio libraries — the pitch detection is
hand-rolled.

## Credits

Originally built as a module of [soichi.us](https://soichi.us) by Soichi Hayashi, extracted
here as a standalone project. Licensed under the MIT License.
