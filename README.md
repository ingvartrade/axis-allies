<p align="center">
  <img src="docs/images/cover.jpg" alt="Axis & Allies Tactical Advisor Cover" width="100%" />
</p>

<h1 align="center">Axis &amp; Allies Tactical Advisor</h1>

<p align="center">
  <strong>Mobile-first tactical companion for Axis &amp; Allies (1941, 1942 Second Edition &amp; Anniversary Edition)</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Maps-1941%20(120%20zones)%20%7C%201942%20(161%20zones)-253C0E?style=flat-square" alt="Digitized Maps" />
  <img src="https://img.shields.io/badge/Engine-Rust%20%2B%20Rayon%20%2B%20Local%20TS-AA361E?style=flat-square" alt="Engine" />
  <img src="https://img.shields.io/badge/Client-React%20%2B%20TypeScript%20%2B%20Vite-3B5323?style=flat-square" alt="Web Stack" />
  <img src="https://img.shields.io/badge/Language-English%20(Default)%20%7C%20Russian-74796C?style=flat-square" alt="Languages" />
</p>

---

## Mobile-First UI Overview

Built on the **Cartographic Staff** light-mode design system (warm parchment `#FAFAF2`, deep olive-drab `#253C0E`, signal terracotta `#AA361E`, crisp `1px` borders, `STIX Two Text` + `PT Sans` + `PT Mono`), optimized for one-handed smartphone use beside a physical game board. **English is the default UI language**, with one-tap **Russian (`EN / RU`)** switching built in.

| Team Setup & Crash Recovery | Interactive Map, Arrows & Guided Mode | Region Card & Unit Steppers |
| :---: | :---: | :---: |
| <img src="docs/images/ui-setup.png" width="240" alt="Setup & Team Selection" /> | <img src="docs/images/ui-map.png" width="240" alt="Tactical Map & Move Arrows" /> | <img src="docs/images/ui-region.png" width="240" alt="Region Card & Unit Steppers" /> |

| Monte Carlo Combat Calculator | Time-Budgeted Strategy Advisor | Match Recording & Replay |
| :---: | :---: | :---: |
| <img src="docs/images/ui-combat.png" width="240" alt="Combat Calculator" /> | <img src="docs/images/ui-advisor.png" width="240" alt="Strategy Advisor" /> | <img src="docs/images/ui-history.png" width="240" alt="Match Recording & Replay" /> |

---

## How It Works

### 1. Real Digitized 1941 & 1942 World Maps with Pan & Zoom
- **Axis & Allies 1941** (`web/src/data/maps/map_1941.json`): **120 digitized zones** (71 land territories + 49 sea zones), 282 adjacency edges, and official starting setups for all 5 powers.
- **Axis & Allies 1942 Second Edition** (`web/src/data/maps/map_1942.json`): **161 digitized zones** (96 land territories + 65 sea zones), 403 adjacency edges, and official 2nd Edition starting setups.
- **Smooth Pan & Zoom (`1.0× – 6.0×`)**: Mouse wheel, mobile pinch-to-zoom, drag-to-pan, and one-tap theater presets (*World*, *Europe / USSR*, *Atlantic / USA*, *Pacific / Asia*, *Africa / India*).
- **Level-of-Detail (LOD) Unit Display**: Compact force counters when zoomed out; zoom to `≥ 2.1×` to read exact unit compositions directly inside each territory block, or tap any zone to inspect all nations' forces with distinct WWII SVG silhouettes for all 12 unit types.

### 2. Guided 6-Phase Delta Workflow & Match Recording
Instead of rebuilding the board every round, record only what changed across all 6 official phases:
1. **Purchase Units** — Staff purchase recommendation tailored to your exact IPC balance + quick unit steppers.
2. **Combat Move** — Interactive map with curved attack arrows (`━━▶`) + positive-EV attack proposals.
3. **Conduct Combat** — Active battles & suggested targets with 1-tap loading into the Monte Carlo calculator.
4. **Non-Combat Move** — Interactive map (`┄┄▶`) + rear-reserve reinforcement suggestions.
5. **Mobilize New Units** — Recommends the optimal Industrial Complex (respecting IPC production cap) and places queued units.
6. **Collect Income** — Automatically sums controlled territory IPCs + National Objectives and advances the turn.

Additional workflow safeguards:
- **Guided Step-by-Step Mode (`🔒`)**: Prevents accidentally skipping ahead to future phases.
- **Allied Assistance Option**: Optionally advise your entire alliance (*Allies* or *Axis*) on their turns.
- **Optional Board Photo Input**: Snap a sector photo for a draft unit estimate, always gated by a **mandatory manual verification & correction screen**.
- **Automatic Match Recording & Crash Recovery**: Every action saves a keyframe to `localStorage` with a timeline replay scrubber in the **History** tab plus JSON export/import.

### 3. Monte Carlo Combat Simulator & 2-Ply Strategy Advisor
- **Authentic Combat Rules**: 1:1 Infantry–Artillery attack pairing, AA gun opening fire, amphibious shore bombardment, submarine surprise strike (without enemy destroyer), 2-HP battleships, and optimal casualty selection. Reports win probability, expected survivors, loss quantiles (`P10 / P50 / P90`), and expected IPC swing.
- **2-Ply Time-Budgeted Advisor (`time_budget_sec`: 4s – 300s)**:
  - **2-Ply Counter-Attack Lookahead (Dead Zones)**: Simulates enemy counter-attacks against your expected survivors and flags high-risk dead-zone trades (`!`) so you don't expose expensive armor.
  - **Capital Safety Reserve**: Automatically holds infantry garrison when your capital is threatened.
  - **Non-Overlapping Unit Allocation**: Never double-counts a stack across two simultaneous attacks.
  - **Early Stop**: Cancel a deep 1–5 minute search at any moment to immediately receive the best plan found so far.
- **Dual Execution Modes**: Runs offline in any mobile/desktop browser via the built-in isomorphic TypeScript engine, and automatically upgrades to the native **Rust + Rayon** HTTP server (`http://localhost:8787`) when running locally.

---

## Repository Structure

```text
axis-allies/
├── docs/
│   ├── ARCHITECTURE.md            # System architecture, graph model & phase delta spec
│   ├── state.schema.json          # JSON Schema (Draft 2020-12) for GameState & Deltas
│   └── images/                    # Cover banner & 6 mobile UI screenshots
├── engine/                        # Rust compute core (Rayon Monte Carlo, Axum API, tests)
├── web/                           # Mobile-first client (TypeScript + React + Vite)
│   └── src/data/maps/             # Digitized map_1941.json & map_1942.json
├── colab_worker/                  # Optional Google Colab batch simulation & weight tuning
└── scripts/
    ├── digitize_triplea_maps.py   # Official 1941 & 1942 map polygon/XML digitizer
    ├── dev.ps1                    # Local dev launcher (Windows)
    └── test.ps1                   # Unified test & build runner
```

---

## Installation & Quick Start

### Prerequisites
- **Node.js 18+** (required for the web client — runs completely standalone).
- **Rust 1.75+ (`cargo`)** — optional, for multi-core native acceleration via `Rayon`.
- **Python 3.10+** — optional, for the Google Colab worker or re-running the map digitizer.

### 1. Run the Web App (works immediately)
```bash
git clone https://github.com/ingvartrade/axis-allies.git
cd axis-allies/web
npm install
npm run dev
```
Open **http://localhost:5173** on your desktop or via your local network IP on a smartphone.

### 2. Optional: Run the Native Rust + Rayon Engine
```bash
cd engine
cargo test
cargo run --release
```
The Rust engine starts on `http://localhost:8787`. The web UI detects it automatically and switches the engine badge from `Local JS` to `Rust (NT)`.

### 3. Run Tests & Production Build
```bash
cd web
npm test
npm run build
```
On Windows PowerShell:
```powershell
.\scripts\dev.ps1
.\scripts\test.ps1
```

### 4. Optional: Google Colab Heavy Worker
Export your match state under **History → Download JSON** and upload it to [`colab_worker/axis_allies_colab_worker.ipynb`](colab_worker/axis_allies_colab_worker.ipynb) for long batch rollouts and evaluation weight tuning with persistent Google Drive checkpoints.
