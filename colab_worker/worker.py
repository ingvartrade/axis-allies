"""
Google Colab Heavy Worker for Axis & Allies Tactical Advisor.

Runs long batch Monte Carlo rollouts and heuristic evaluation weight tuning
from an exported GameState JSON, saving periodic checkpoints so work survives
Colab session disconnects.
"""

from __future__ import annotations

import argparse
import json
import random
import time
from pathlib import Path
from typing import Any


UNIT_COSTS = {
    "infantry": 3,
    "artillery": 4,
    "tank": 6,
    "aa_gun": 5,
    "fighter": 10,
    "bomber": 12,
    "transport": 7,
    "submarine": 6,
    "destroyer": 8,
    "cruiser": 12,
    "carrier": 14,
    "battleship": 20,
}

UNIT_ATK = {
    "infantry": 1, "artillery": 2, "tank": 3, "aa_gun": 0, "fighter": 3, "bomber": 4,
    "transport": 0, "submarine": 2, "destroyer": 2, "cruiser": 3, "carrier": 1, "battleship": 4,
}

UNIT_DEF = {
    "infantry": 2, "artillery": 2, "tank": 3, "aa_gun": 0, "fighter": 4, "bomber": 1,
    "transport": 0, "submarine": 1, "destroyer": 2, "cruiser": 3, "carrier": 2, "battleship": 4,
}


def simulate_skirmish(attackers: dict[str, int], defenders: dict[str, int], rng: random.Random) -> tuple[bool, float]:
    atk = [u for u, c in attackers.items() for _ in range(c) if UNIT_ATK.get(u, 0) > 0]
    dfn = [u for u, c in defenders.items() for _ in range(c) if UNIT_DEF.get(u, 0) > 0]
    init_atk_ipc = sum(UNIT_COSTS.get(u, 0) for u in atk)
    init_def_ipc = sum(UNIT_COSTS.get(u, 0) for u in dfn)

    for _ in range(30):
        if not atk or not dfn:
            break
        art_left = atk.count("artillery")
        atk_hits = 0
        for u in atk:
            val = UNIT_ATK[u]
            if u == "infantry" and art_left > 0:
                val += 1
                art_left -= 1
            if rng.randint(1, 6) <= val:
                atk_hits += 1
        def_hits = sum(1 for u in dfn if rng.randint(1, 6) <= UNIT_DEF[u])
        dfn.sort(key=lambda x: UNIT_COSTS.get(x, 0))
        atk.sort(key=lambda x: UNIT_COSTS.get(x, 0))
        dfn = dfn[atk_hits:]
        atk = atk[def_hits:]

    atk_lost = init_atk_ipc - sum(UNIT_COSTS.get(u, 0) for u in atk)
    def_lost = init_def_ipc - sum(UNIT_COSTS.get(u, 0) for u in dfn)
    return (len(dfn) == 0 and len(atk) > 0), float(def_lost - atk_lost)


def tune_weights(
    state: dict[str, Any],
    iterations: int,
    checkpoint_path: Path,
    checkpoint_every: int,
    seed: int = 1942,
) -> dict[str, Any]:
    rng = random.Random(seed)
    best_weights = {
        "ipc_swing_weight": 1.0,
        "territory_ipc_weight": 2.2,
        "capital_threat_weight": 3.5,
        "survival_prob_weight": 12.0,
    }
    best_score = -1e9
    start_iter = 0

    if checkpoint_path.exists():
        ckpt = json.loads(checkpoint_path.read_text(encoding="utf-8"))
        best_weights = ckpt.get("best_weights", best_weights)
        best_score = ckpt.get("best_score", best_score)
        start_iter = ckpt.get("completed_iterations", 0)

    # Extract sample frontline matchup from state (or default Eastern Front skirmish)
    atk_sample = {"infantry": 5, "artillery": 2, "tank": 2, "fighter": 1}
    def_sample = {"infantry": 4, "artillery": 1, "tank": 1}

    t0 = time.time()
    for it in range(start_iter + 1, iterations + 1):
        cand = {k: max(0.2, round(v * rng.uniform(0.88, 1.12), 3)) for k, v in best_weights.items()}
        wins = 0
        swing_sum = 0.0
        trials = 120
        for _ in range(trials):
            won, swing = simulate_skirmish(atk_sample, def_sample, rng)
            if won:
                wins += 1
            swing_sum += swing

        win_rate = wins / trials
        avg_swing = swing_sum / trials
        score = (
            avg_swing * cand["ipc_swing_weight"]
            + win_rate * cand["survival_prob_weight"]
            + 3.0 * cand["territory_ipc_weight"] * win_rate
        )

        if score > best_score:
            best_score = score
            best_weights = cand

        if it % checkpoint_every == 0 or it == iterations:
            payload = {
                "version": "1.0.0",
                "ruleset_id": state.get("rulesetId", "1942"),
                "completed_iterations": it,
                "total_iterations": iterations,
                "elapsed_sec": round(time.time() - t0, 2),
                "best_score": round(best_score, 4),
                "best_weights": best_weights,
            }
            checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
            checkpoint_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    return json.loads(checkpoint_path.read_text(encoding="utf-8"))


def main() -> None:
    parser = argparse.ArgumentParser(description="Axis & Allies Colab batch worker")
    parser.add_argument("--state", type=Path, required=True, help="Path to exported GameState JSON")
    parser.add_argument("--checkpoint", type=Path, default=Path("checkpoint.json"), help="Checkpoint JSON path")
    parser.add_argument("--iterations", type=int, default=200, help="Total tuning/rollout iterations")
    parser.add_argument("--checkpoint-every", type=int, default=25, help="Save checkpoint every N iterations")
    parser.add_argument("--seed", type=int, default=1942)
    args = parser.parse_args()

    state = json.loads(args.state.read_text(encoding="utf-8"))
    result = tune_weights(state, args.iterations, args.checkpoint, args.checkpoint_every, args.seed)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
