# Remap ECU

[![CI](https://github.com/tegars5/remap-ecu/actions/workflows/ci.yml/badge.svg)](https://github.com/tegars5/remap-ecu/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Live demo](https://tegars5.github.io/remap-ecu/)** · [Bahasa Indonesia](README.id.md)

A motorcycle ECU map editor that runs entirely in the browser, inspired by TunerPro RT. Open a firmware dump, edit its fuel and
ignition maps in 3D, watch a simulated engine drive through them, and turn a data log into fuel corrections.
No files are uploaded; there is no server.

![Editing a fuel map, tracing the simulated engine, the live dashboard, AFR analysis, and defining a new map from raw bytes](docs/media/demo.gif)

The demo opens with a fictional ECU, so you can try everything without a bike or a cable. The interface is in Indonesian.

> **Do not flash the sample files to a motorcycle.** Edits to a real ECU must be verified on a dyno with a wideband AFR sensor.
> This app does not flash or dump ECUs.

## What it does

| | |
|---|---|
| **Map editor** | Heatmap grid and 3D surface, bulk math, axis-aware interpolation and smoothing, spreadsheet copy and paste, undo and redo |
| **XDF support** | Reads TunerPro definition files, including per-cell equations and linked variables. A visual builder creates and edits definitions |
| **File formats** | BIN, Intel HEX, and Motorola S-Record, with per-record checksum validation |
| **Hex viewer** | Selection syncs both ways with the map. Select raw bytes and the app guesses data type and dimensions |
| **Compare and checksums** | Per-parameter diff against a reference file. Sum, XOR, and CRC checksums are corrected on export |
| **Real time** | Engine simulator, Web Serial (text streams and ELM327), live cell tracing, recording, CSV import, and playback |
| **AFR correction** | Bins a log into fuel map cells, filters out unreliable samples, and proposes capped corrections you review before applying |

| Live tracing | Dashboard |
|---|---|
| ![Fuel map with the active cells highlighted during a dyno pull](docs/media/tracing.png) | ![Gauges and live charts](docs/media/dashboard.png) |
| **AFR correction** | **XDF builder** |
| ![Suggested fuel changes per cell](docs/media/afr.png) | ![Defining a table with a live preview of its values](docs/media/builder.png) |

## Try it in two minutes

1. In **Fuel Map**, drag over some cells, keep `%`, type `5`, and press **Terapkan** (Apply).
2. In the bottom bar choose **Dyno pull** and press **Mulai** (Start). The cells the engine is using light up.
   The simulator runs on the map you are editing, so adding fuel lowers the AFR.
3. In **Compare**, press **Tukar** (Swap) to work on the stock map, then choose **Log contoh** (Sample log) in the **Log** menu.
   **Koreksi AFR** (AFR correction) finds the fueling errors planted in it.
4. **Ekspor BIN** (Export BIN) fixes the checksum and downloads a new file.

## Engineering decisions

- **Bytes are the single source of truth.** The firmware image is immutable in the store, and every change goes through one `commit()`
  as a patch. Physical values are always recomputed from bytes, so the grid, 3D view, hex view, and undo history cannot drift apart.
- **Never guess.** XDF has no formal public specification. When an equation is ambiguous or cannot be inverted, the parameter becomes
  read-only with a reason, because a wrong value could damage an engine.
- **No `eval`.** Equations from untrusted files go through a small hand-written parser and compiler with cycle and depth limits.
- **Lossless XDF edits.** The builder patches the original XML tree and writes only what changed, so elements the app does not
  understand survive a round trip.
- **Pure core.** Parsing, conversions, checksums, and analysis do not depend on React or the store.
- **Measure, then optimize.** Typing in the definition dialog on a 1,500-table XDF took about 2.5 s per keystroke. Profiling pointed to
  repeated equation inversion and full-file previews; it now takes about 20 ms.

```
src/core/    pure logic: binary, equations, XDF, file formats, checksums, diff
src/rt/      real time: simulator, serial protocols, logs, tracing, AFR analysis
src/store/   Zustand state, undo history, IndexedDB autosave
src/ui/      React components
```

**Stack:** React 19, TypeScript, Zustand, Vite, Tailwind CSS, Plotly (3D only, loaded on demand), Vitest, Puppeteer.

## Quality

Every push runs the unit tests, the type-checked production build, and an end-to-end browser test of that build. `main` is published
to GitHub Pages only when all of them pass.

The parser was also checked against 23 public XDF files. Values have **not** yet been compared side by side with TunerPro, and the
serial connection has only been tested against simulated devices.

## Run it locally

Requires Node.js 22.18 or later.

```bash
npm install
npm run dev
```

| Command | Purpose |
|---|---|
| `npm run test` | Unit tests |
| `npm run build` | Type-check and build to `dist/` |
| `npm run smoke` | End-to-end test in headless Chrome or Edge (build first) |
| `npm run media` | Regenerate the GIF and screenshots above (build first) |

Web Serial needs desktop Chrome or Edge.

## Documentation

The [full user guide](README.id.md), [requirements](PRD.md), [architecture rules](CLAUDE.md), [design system](DESIGN.md), and
[changelog](CHANGELOG.md) are in Indonesian.

## License

[MIT](LICENSE)
