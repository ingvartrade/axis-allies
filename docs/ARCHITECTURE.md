# Axis & Allies Tactical Advisor — Architecture & Data Model

## 1. Repository Layout

```text
axis-allies-advisor/
├── docs/
│   ├── ARCHITECTURE.md            # System design, graph/unit model, phase delta semantics
│   └── state.schema.json          # JSON Schema (Draft 2020-12) for GameState & Deltas
├── engine/                        # Rust core (graph, rules, Monte Carlo, Rayon advisor, HTTP API)
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs                 # Public crate exports
│       ├── main.rs                # Axum HTTP server (:8787) + CLI mode
│       ├── model.rs               # Graph, territories/sea zones, units, GameState, PhaseDelta
│       ├── rules.rs               # Modular rulesets: 1942 Second Edition & Anniversary Edition
│       ├── combat.rs              # Monte Carlo combat engine (quantiles, IPC swing, special rules)
│       └── advisor.rs             # Time-budgeted strategic search (Rayon, progress, early stop)
├── web/                           # Mobile-first TypeScript + React + Vite PWA-ready client
│   └── src/
│       ├── types/game.ts          # TypeScript types aligned with docs/state.schema.json
│       ├── data/rulesets.ts       # Map graph & unit definitions for 1942 & Anniversary
│       ├── engine/                # Local TS engine (isomorphic fallback) + Rust HTTP bridge
│       ├── store/useGameStore.ts  # Autosave (localStorage), 6-phase delta history, Undo stack
│       └── components/            # Touch-first views: Combat, Region, Phases, Advisor, Photo
├── colab_worker/                  # Optional Google Colab heavy simulation & weight tuning worker
│   ├── worker.py                  # Checkpointable batch simulator & heuristic weight optimizer
│   └── axis_allies_colab_worker.ipynb
└── scripts/
    ├── dev.ps1                    # Local dev launcher
    └── test.ps1                   # Unified test runner (Vitest + Cargo test)
```

## 2. Core Data Model

### 2.1 Ruleset Modularity (`1942` vs `anniversary`)
Each ruleset is a declarative configuration object defining:
- **Nations & Turn Order**:
  - `1942`: `USSR -> Germany -> UK -> Japan -> USA` (5 powers)
  - `anniversary`: `USSR -> Germany -> UK -> Japan -> USA -> Italy` (6 powers, plus China special infantry rule)
- **Unit Catalog**: Cost (IPC), Attack, Defense, Movement, HP (e.g., Battleship = 2 HP), domain (`land | sea | air`), transport capacity, AA/bombardment/sub-first-strike flags, and Artillery-Infantry support pairing.
- **Map Graph**:
  - **Nodes (`Zone`)**: `id`, `name`, `kind` (`land | sea`), `ipc`, `owner`, `originalOwner`, `isCapital`, `isVictoryCity`, `hasIndustrialComplex`, `aaGuns`, and `units: Record<NationId, Record<UnitType, number>>`.
  - **Edges (`Edge`)**: Typed adjacency edges:
    - `land`: standard land border
    - `sea`: sea zone to sea zone
    - `coastal`: land <-> sea (for amphibious assaults, offloading, shore bombardment, air landing checks)
    - `strait`: canal/strait with `controlledByZones` (e.g. Suez Canal, Panama Canal, Turkish Straits)
    - `air`: air-only transit (equals union of land/sea/coastal, constrained by remaining movement & friendly landing zone)

### 2.2 Delta-Based 6-Phase Turn Model
To keep phone input fast during a tabletop game, users never rebuild the whole board. Every turn records **Phase Deltas** across the 6 official phases:
1. `purchase_units`: deduct IPCs, queue purchased units in `mobilizationQueue`.
2. `combat_move`: move specific unit counts `from -> to` (validating adjacency/range).
3. `conduct_combat`: apply casualties & zone capture (either from actual dice or Monte Carlo expected outcome).
4. `non_combat_move`: relocate surviving land/sea/air units (including landing air units).
5. `mobilize_new_units`: place queued units onto Industrial Complexes (respecting IPC production cap).
6. `collect_income`: compute territory IPC total + National Objectives (Anniversary), add to treasury, advance to next nation.

Every mutation pushes a lightweight snapshot/inverse entry onto the **Undo Stack** and auto-saves to `localStorage`.

### 2.3 Engine Execution Modes
- **Native Rust Engine (`engine/`, port `8787`)**: Uses `rayon` across all CPU cores for 10,000+ Monte Carlo trials in milliseconds and deep 60–300s beam/MCTS strategic search with atomic cancellation (`early_stop`) and live progress polling.
- **In-Browser Fallback (`web/src/engine/`)**: Implements the exact same combat rules and progressive time-budgeted advisor in TypeScript so the app works offline on any phone without a backend server.
- **Google Colab Worker (`colab_worker/`)**: Accepts exported `GameState` JSON + evaluation weight vectors, runs thousands of multi-turn rollouts on Colab's multi-core VM, and saves JSON checkpoints every N iterations.
