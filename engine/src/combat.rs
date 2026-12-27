use crate::model::{CombatRequest, CombatResult, Quantiles, RulesetId, UnitDomain, UnitType};
use crate::rules::unit_stats;
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use rayon::prelude::*;
use std::collections::HashMap;

#[derive(Debug, Clone)]
struct CombatUnit {
    unit_type: UnitType,
    attack: u8,
    defense: u8,
    cost: u32,
    hp: u8,
    domain: UnitDomain,
    is_sub: bool,
    is_destroyer: bool,
    is_aa: bool,
}

fn expand_units(ruleset: RulesetId, map: &HashMap<UnitType, u32>) -> Vec<CombatUnit> {
    let mut list = Vec::new();
    for (&u_type, &count) in map {
        let s = unit_stats(ruleset, u_type);
        for _ in 0..count {
            list.push(CombatUnit {
                unit_type: u_type,
                attack: s.attack,
                defense: s.defense,
                cost: s.cost,
                hp: s.hp,
                domain: s.domain,
                is_sub: s.is_sub,
                is_destroyer: s.is_destroyer,
                is_aa: s.is_aa,
            });
        }
    }
    list
}

fn total_ipc(ruleset: RulesetId, map: &HashMap<UnitType, u32>) -> u32 {
    map.iter()
        .map(|(&u, &c)| unit_stats(ruleset, u).cost * c)
        .sum()
}

fn remaining_ipc(units: &[CombatUnit]) -> u32 {
    units.iter().map(|u| u.cost).sum()
}

/// Apply `hits` to a force using optimal casualty selection:
/// 1) Absorb 1st hit on undamaged 2-HP Battleships (free damage absorption).
/// 2) Remove cheapest combat units first (excluding AA guns unless no other units).
fn apply_casualties(units: &mut Vec<CombatUnit>, mut hits: u32, only_air: bool) {
    if hits == 0 || units.is_empty() {
        return;
    }

    if only_air {
        // AA hits apply strictly to air units (cheapest air first)
        units.sort_by_key(|u| (u.domain != UnitDomain::Air, u.cost));
        let mut kept = Vec::with_capacity(units.len());
        for u in units.drain(..) {
            if hits > 0 && u.domain == UnitDomain::Air {
                hits -= 1;
            } else {
                kept.push(u);
            }
        }
        *units = kept;
        return;
    }

    // Step 1: Tip undamaged 2-HP units (Battleships)
    for u in units.iter_mut() {
        if hits == 0 {
            break;
        }
        if u.hp > 1 {
            u.hp -= 1;
            hits -= 1;
        }
    }

    if hits == 0 {
        return;
    }

    // Step 2: Sort by casualty priority (transports/AA last if defending, otherwise cheapest first)
    units.sort_by_key(|u| {
        let priority = match u.unit_type {
            UnitType::Infantry => 1,
            UnitType::Artillery => 2,
            UnitType::Submarine => 3,
            UnitType::Tank => 4,
            UnitType::Destroyer => 5,
            UnitType::Fighter => 6,
            UnitType::Cruiser => 7,
            UnitType::Bomber => 8,
            UnitType::Carrier => 9,
            UnitType::Battleship => 10,
            UnitType::Transport => 11,
            UnitType::AaGun => 12,
        };
        (priority, u.cost)
    });

    let mut kept = Vec::with_capacity(units.len());
    for u in units.drain(..) {
        if hits > 0 {
            hits -= 1;
        } else {
            kept.push(u);
        }
    }
    *units = kept;
}

fn roll_hits(rng: &mut StdRng, threshold: u8) -> u32 {
    if threshold == 0 {
        return 0;
    }
    if rng.gen_range(1..=6) <= threshold {
        1
    } else {
        0
    }
}

struct TrialOutcome {
    attacker_won: bool,
    defender_won: bool,
    attacker_survivors: usize,
    defender_survivors: usize,
    attacker_ipc_lost: u32,
    defender_ipc_lost: u32,
    rounds: u32,
}

fn run_single_trial(req: &CombatRequest, seed: u64) -> TrialOutcome {
    let mut rng = StdRng::seed_from_u64(seed);
    let mut atk = expand_units(req.ruleset_id, &req.attackers);
    let mut def = expand_units(req.ruleset_id, &req.defenders);

    let init_atk_ipc = total_ipc(req.ruleset_id, &req.attackers);
    let init_def_ipc = total_ipc(req.ruleset_id, &req.defenders);

    // 1. Opening Fire: AA Guns (1942/Anniversary: up to 3 shots per AA gun, max 1 per attacking plane)
    if !req.is_sea_battle {
        let aa_count = def.iter().filter(|u| u.is_aa).count();
        let air_count = atk.iter().filter(|u| u.domain == UnitDomain::Air).count();
        let shots = (aa_count * 3).min(air_count);
        let mut aa_hits = 0;
        for _ in 0..shots {
            aa_hits += roll_hits(&mut rng, 1);
        }
        apply_casualties(&mut atk, aa_hits, true);
    }

    // Remove AA guns from combat rounds after opening fire
    def.retain(|u| !u.is_aa);

    // 2. Opening Fire: Shore Bombardment (if amphibious)
    if req.is_amphibious && !req.is_sea_battle && !req.bombard_units.is_empty() {
        let bombardiers = expand_units(req.ruleset_id, &req.bombard_units);
        let mut b_hits = 0;
        for b in &bombardiers {
            b_hits += roll_hits(&mut rng, b.attack);
        }
        apply_casualties(&mut def, b_hits, false);
    }

    let mut rounds = 0u32;
    const MAX_ROUNDS: u32 = 40;

    while !atk.is_empty() && !def.is_empty() && rounds < MAX_ROUNDS {
        // Stop if neither side has any combat power left (e.g. only transports)
        let atk_has_fire = atk.iter().any(|u| u.attack > 0);
        let def_has_fire = def.iter().any(|u| u.defense > 0);
        if !atk_has_fire && !def_has_fire {
            break;
        }
        rounds += 1;

        let atk_has_dd = atk.iter().any(|u| u.is_destroyer);
        let def_has_dd = def.iter().any(|u| u.is_destroyer);

        // Submarines surprise strike (sea battles only)
        if req.is_sea_battle {
            if !def_has_dd {
                let mut sub_hits = 0;
                for u in atk.iter().filter(|u| u.is_sub) {
                    sub_hits += roll_hits(&mut rng, u.attack);
                }
                apply_casualties(&mut def, sub_hits, false);
            }
            if !atk_has_dd {
                let mut sub_hits = 0;
                for u in def.iter().filter(|u| u.is_sub) {
                    sub_hits += roll_hits(&mut rng, u.defense);
                }
                apply_casualties(&mut atk, sub_hits, false);
            }
        }

        if atk.is_empty() || def.is_empty() {
            break;
        }

        // Count Artillery for Infantry +1 attack support
        let mut art_support = atk
            .iter()
            .filter(|u| u.unit_type == UnitType::Artillery)
            .count();

        let mut atk_hits = 0u32;
        for u in &atk {
            if req.is_sea_battle && u.is_sub && !def_has_dd {
                continue; // Already fired in surprise strike
            }
            let effective_atk = if u.unit_type == UnitType::Infantry && art_support > 0 {
                art_support -= 1;
                u.attack + 1
            } else {
                u.attack
            };
            atk_hits += roll_hits(&mut rng, effective_atk);
        }

        let mut def_hits = 0u32;
        for u in &def {
            if req.is_sea_battle && u.is_sub && !atk_has_dd {
                continue; // Already fired in surprise strike
            }
            def_hits += roll_hits(&mut rng, u.defense);
        }

        apply_casualties(&mut def, atk_hits, false);
        apply_casualties(&mut atk, def_hits, false);
    }

    // For land capture, attacker needs at least one surviving land unit (not just air)
    let atk_can_take = if req.is_sea_battle {
        !atk.is_empty()
    } else {
        atk.iter().any(|u| u.domain == UnitDomain::Land)
    };

    let attacker_won = def.is_empty() && atk_can_take;
    let defender_won = atk.is_empty() && !def.is_empty();

    let atk_ipc_lost = init_atk_ipc.saturating_sub(remaining_ipc(&atk));
    let def_ipc_lost = init_def_ipc.saturating_sub(remaining_ipc(&def));

    TrialOutcome {
        attacker_won,
        defender_won,
        attacker_survivors: atk.len(),
        defender_survivors: def.len(),
        attacker_ipc_lost: atk_ipc_lost,
        defender_ipc_lost: def_ipc_lost,
        rounds,
    }
}

fn compute_quantiles(sorted: &[u32]) -> Quantiles {
    if sorted.is_empty() {
        return Quantiles {
            p10: 0.0,
            p50: 0.0,
            p90: 0.0,
        };
    }
    let idx = |q: f64| -> f64 {
        let pos = ((sorted.len() - 1) as f64 * q).round() as usize;
        sorted[pos.min(sorted.len() - 1)] as f64
    };
    Quantiles {
        p10: idx(0.10),
        p50: idx(0.50),
        p90: idx(0.90),
    }
}

/// Runs `req.trials` parallel Monte Carlo combat simulations via Rayon.
pub fn simulate_combat(req: &CombatRequest) -> CombatResult {
    let trials = req.trials.clamp(100, 100_000);
    let base_seed = req.seed.unwrap_or(0xA11_E5_1942);

    let outcomes: Vec<TrialOutcome> = (0..trials)
        .into_par_iter()
        .map(|i| {
            let trial_seed = base_seed.wrapping_add((i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));
            run_single_trial(req, trial_seed)
        })
        .collect();

    let n = trials as f64;
    let mut atk_wins = 0u32;
    let mut def_wins = 0u32;
    let mut sum_atk_surv = 0usize;
    let mut sum_def_surv = 0usize;
    let mut sum_atk_ipc = 0u64;
    let mut sum_def_ipc = 0u64;
    let mut sum_rounds = 0u64;

    let mut atk_losses: Vec<u32> = Vec::with_capacity(trials as usize);
    let mut def_losses: Vec<u32> = Vec::with_capacity(trials as usize);

    for o in &outcomes {
        if o.attacker_won {
            atk_wins += 1;
        } else if o.defender_won {
            def_wins += 1;
        }
        sum_atk_surv += o.attacker_survivors;
        sum_def_surv += o.defender_survivors;
        sum_atk_ipc += o.attacker_ipc_lost as u64;
        sum_def_ipc += o.defender_ipc_lost as u64;
        sum_rounds += o.rounds as u64;
        atk_losses.push(o.attacker_ipc_lost);
        def_losses.push(o.defender_ipc_lost);
    }

    atk_losses.sort_unstable();
    def_losses.sort_unstable();

    let attacker_win_prob = atk_wins as f64 / n;
    let defender_win_prob = def_wins as f64 / n;
    let draw_prob = (1.0 - attacker_win_prob - defender_win_prob).max(0.0);

    let avg_attacker_ipc_lost = sum_atk_ipc as f64 / n;
    let avg_defender_ipc_lost = sum_def_ipc as f64 / n;

    // Expected IPC swing includes territory IPC value swing (x2: +IPC for attacker, -IPC for defender)
    let expected_ipc_swing = (avg_defender_ipc_lost - avg_attacker_ipc_lost)
        + (attacker_win_prob * (req.territory_ipc as f64) * 2.0);

    CombatResult {
        trials,
        attacker_win_prob,
        defender_win_prob,
        draw_prob,
        avg_attacker_survivors: sum_atk_surv as f64 / n,
        avg_defender_survivors: sum_def_surv as f64 / n,
        avg_attacker_ipc_lost,
        avg_defender_ipc_lost,
        expected_ipc_swing,
        attacker_loss_quantiles: compute_quantiles(&atk_losses),
        defender_loss_quantiles: compute_quantiles(&def_losses),
        avg_rounds: sum_rounds as f64 / n,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_overwhelming_force_wins() {
        let mut atk = HashMap::new();
        atk.insert(UnitType::Tank, 6);
        atk.insert(UnitType::Infantry, 4);

        let mut def = HashMap::new();
        def.insert(UnitType::Infantry, 2);

        let res = simulate_combat(&CombatRequest {
            ruleset_id: RulesetId::Edition1942,
            is_sea_battle: false,
            is_amphibious: false,
            territory_ipc: 3,
            attackers: atk,
            defenders: def,
            bombard_units: HashMap::new(),
            trials: 2000,
            seed: Some(42),
        });

        assert!(res.attacker_win_prob > 0.98);
        assert!(res.expected_ipc_swing > 0.0);
        assert!(res.attacker_loss_quantiles.p10 <= res.attacker_loss_quantiles.p50);
        assert!(res.attacker_loss_quantiles.p50 <= res.attacker_loss_quantiles.p90);
    }

    #[test]
    fn test_infantry_artillery_pairing_improves_odds() {
        let mut atk_plain = HashMap::new();
        atk_plain.insert(UnitType::Infantry, 4);

        let mut atk_paired = HashMap::new();
        atk_paired.insert(UnitType::Infantry, 2);
        atk_paired.insert(UnitType::Artillery, 2);

        let mut def = HashMap::new();
        def.insert(UnitType::Infantry, 3);

        let r_plain = simulate_combat(&CombatRequest {
            ruleset_id: RulesetId::Edition1942,
            is_sea_battle: false,
            is_amphibious: false,
            territory_ipc: 2,
            attackers: atk_plain,
            defenders: def.clone(),
            bombard_units: HashMap::new(),
            trials: 3000,
            seed: Some(99),
        });

        let r_paired = simulate_combat(&CombatRequest {
            ruleset_id: RulesetId::Edition1942,
            is_sea_battle: false,
            is_amphibious: false,
            territory_ipc: 2,
            attackers: atk_paired,
            defenders: def,
            bombard_units: HashMap::new(),
            trials: 3000,
            seed: Some(99),
        });

        assert!(r_paired.attacker_win_prob > r_plain.attacker_win_prob + 0.15);
    }

    #[test]
    fn test_battleship_two_hit_absorption() {
        let mut atk = HashMap::new();
        atk.insert(UnitType::Battleship, 2);

        let mut def = HashMap::new();
        def.insert(UnitType::Cruiser, 2);

        let res = simulate_combat(&CombatRequest {
            ruleset_id: RulesetId::Edition1942,
            is_sea_battle: true,
            is_amphibious: false,
            territory_ipc: 0,
            attackers: atk,
            defenders: def,
            bombard_units: HashMap::new(),
            trials: 2000,
            seed: Some(7),
        });

        assert!(res.attacker_win_prob > 0.90);
        assert!(res.avg_attacker_survivors > 1.7);
    }
}
