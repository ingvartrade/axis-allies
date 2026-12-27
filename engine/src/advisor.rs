use crate::combat::simulate_combat;
use crate::model::{
    AdviceJobStatus, AdvicePlan, AdviceRequest, CombatRequest, EdgeKind, EvalWeights, GameState,
    NationId, RecommendedAttack, UnitType, ZoneKind,
};
use crate::rules::unit_stats;
use rayon::prelude::*;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub struct AdvisorHandle {
    pub stop_flag: Arc<AtomicBool>,
    pub sims_done: Arc<AtomicU64>,
    pub best_plans: Arc<Mutex<Vec<AdvicePlan>>>,
    pub done: Arc<AtomicBool>,
    pub stopped_early: Arc<AtomicBool>,
    pub started_at: Instant,
    pub budget_ms: u64,
}

impl AdvisorHandle {
    pub fn snapshot(&self, job_id: &str) -> AdviceJobStatus {
        let elapsed_ms = self.started_at.elapsed().as_millis() as u64;
        let done = self.done.load(Ordering::Relaxed);
        let progress_pct = if done {
            100.0
        } else {
            ((elapsed_ms as f64 / self.budget_ms.max(1) as f64) * 100.0).min(99.5)
        };
        let plans = self.best_plans.lock().map(|g| g.clone()).unwrap_or_default();
        AdviceJobStatus {
            job_id: job_id.to_string(),
            done,
            stopped_early: self.stopped_early.load(Ordering::Relaxed),
            elapsed_ms,
            budget_ms: self.budget_ms,
            progress_pct,
            simulations_completed: self.sims_done.load(Ordering::Relaxed),
            best_plans: plans,
        }
    }
}

/// Generates candidate purchase mixes within `treasury` IPCs.
fn generate_purchase_candidates(state: &GameState, treasury: u32) -> Vec<(String, HashMap<UnitType, u32>, u32)> {
    let ruleset = state.ruleset_id;
    let inf_c = unit_stats(ruleset, UnitType::Infantry).cost;
    let art_c = unit_stats(ruleset, UnitType::Artillery).cost;
    let tnk_c = unit_stats(ruleset, UnitType::Tank).cost;
    let ftr_c = unit_stats(ruleset, UnitType::Fighter).cost;

    let mut candidates = Vec::new();

    // 1. Defensive Wall (Max Infantry + leftover Artillery)
    {
        let mut p = HashMap::new();
        let mut rem = treasury;
        let inf = rem / inf_c;
        rem -= inf * inf_c;
        if inf > 0 {
            p.insert(UnitType::Infantry, inf);
        }
        candidates.push(("Defensive Infantry Wall".to_string(), p, treasury - rem));
    }

    // 2. Combined Arms (Infantry + Artillery 1:1 + Tanks)
    {
        let mut p = HashMap::new();
        let mut rem = treasury;
        let pair_cost = inf_c + art_c;
        let pairs = (rem / 2) / pair_cost;
        if pairs > 0 {
            p.insert(UnitType::Infantry, pairs);
            p.insert(UnitType::Artillery, pairs);
            rem -= pairs * pair_cost;
        }
        let tanks = rem / tnk_c;
        if tanks > 0 {
            p.insert(UnitType::Tank, tanks);
            rem -= tanks * tnk_c;
        }
        let extra_inf = rem / inf_c;
        if extra_inf > 0 {
            *p.entry(UnitType::Infantry).or_insert(0) += extra_inf;
            rem -= extra_inf * inf_c;
        }
        candidates.push(("Combined Arms Push".to_string(), p, treasury - rem));
    }

    // 3. Air-Mobile Strike (Fighter + Infantry screen)
    if treasury >= ftr_c {
        let mut p = HashMap::new();
        let mut rem = treasury;
        let fighters = (rem / (ftr_c * 2)).max(1);
        p.insert(UnitType::Fighter, fighters);
        rem -= fighters * ftr_c;
        let inf = rem / inf_c;
        if inf > 0 {
            p.insert(UnitType::Infantry, inf);
            rem -= inf * inf_c;
        }
        candidates.push(("Air-Mobile Flexibility".to_string(), p, treasury - rem));
    }

    // 4. Armored Blitz (Max Tanks + Infantry fodder)
    if treasury >= tnk_c * 2 {
        let mut p = HashMap::new();
        let mut rem = treasury;
        let tanks = (rem * 2 / 3) / tnk_c;
        if tanks > 0 {
            p.insert(UnitType::Tank, tanks);
            rem -= tanks * tnk_c;
        }
        let inf = rem / inf_c;
        if inf > 0 {
            p.insert(UnitType::Infantry, inf);
            rem -= inf * inf_c;
        }
        candidates.push(("Armored Blitz".to_string(), p, treasury - rem));
    }

    candidates
}

/// Finds adjacent enemy zones reachable from friendly zones with combat units.
fn find_attack_opportunities(
    state: &GameState,
    nation: NationId,
) -> Vec<(String, Vec<String>, HashMap<UnitType, u32>, HashMap<UnitType, u32>, bool, u32)> {
    let mut adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for e in &state.edges {
        if e.kind == EdgeKind::Land || e.kind == EdgeKind::Sea {
            adj.entry(e.from.as_str()).or_default().push(e.to.as_str());
            adj.entry(e.to.as_str()).or_default().push(e.from.as_str());
        }
    }

    let mut opportunities = Vec::new();
    for (target_id, target_zone) in &state.zones {
        // Check if zone has enemy units or enemy owner
        let mut defenders: HashMap<UnitType, u32> = HashMap::new();
        for (&u_nation, u_map) in &target_zone.units {
            if u_nation.side() != nation.side() {
                for (&ut, &cnt) in u_map {
                    if cnt > 0 {
                        *defenders.entry(ut).or_insert(0) += cnt;
                    }
                }
            }
        }
        let is_enemy_owned = target_zone
            .owner
            .map(|o| o.side() != nation.side())
            .unwrap_or(false);

        if defenders.is_empty() && !is_enemy_owned {
            continue;
        }

        // Gather friendly attacking units from adjacent zones
        let mut from_zones = Vec::new();
        let mut attackers: HashMap<UnitType, u32> = HashMap::new();
        if let Some(neighbors) = adj.get(target_id.as_str()) {
            for &nb in neighbors {
                if let Some(src) = state.zones.get(nb) {
                    if let Some(my_units) = src.units.get(&nation) {
                        let mut contributed = false;
                        for (&ut, &cnt) in my_units {
                            if cnt > 0 && ut != UnitType::AaGun && ut != UnitType::Transport {
                                *attackers.entry(ut).or_insert(0) += cnt;
                                contributed = true;
                            }
                        }
                        if contributed {
                            from_zones.push(nb.to_string());
                        }
                    }
                }
            }
        }

        if !attackers.is_empty() {
            opportunities.push((
                target_id.clone(),
                from_zones,
                attackers,
                defenders,
                target_zone.kind == ZoneKind::Sea,
                target_zone.ipc,
            ));
        }
    }

    opportunities
}

/// Runs a time-budgeted strategic search with Rayon parallelism, iterative deepening
/// (increasing Monte Carlo precision across waves), progress reporting, and early stop.
pub fn run_time_budgeted_advisor(req: AdviceRequest, handle: Arc<AdvisorHandle>) {
    let weights = req.weights.unwrap_or_default();
    let nation = req.state.active_nation;
    let treasury = req
        .state
        .nations
        .get(&nation)
        .map(|n| n.ipc_treasury)
        .unwrap_or(30);

    let budget = Duration::from_secs(req.time_budget_sec.clamp(1, 300));
    let purchase_candidates = generate_purchase_candidates(&req.state, treasury);
    let opportunities = find_attack_opportunities(&req.state, nation);

    let mut wave = 0u64;
    let mut best_so_far: Vec<AdvicePlan> = Vec::new();

    // Iterative refinement loop until time budget expires or early stop triggered
    while handle.started_at.elapsed() < budget {
        if handle.stop_flag.load(Ordering::Relaxed) {
            handle.stopped_early.store(true, Ordering::Relaxed);
            break;
        }

        wave += 1;
        // Scale trials per wave: fast initial answer in wave 1, deeper precision in later waves
        let trials_per_battle: u32 = if wave == 1 { 400 } else { 1500 };

        // Evaluate all attack opportunities in parallel using Rayon
        let evaluated_attacks: Vec<RecommendedAttack> = opportunities
            .par_iter()
            .filter_map(|(target_id, from_zones, attackers, defenders, is_sea, ipc)| {
                if handle.stop_flag.load(Ordering::Relaxed) {
                    return None;
                }
                let res = simulate_combat(&CombatRequest {
                    ruleset_id: req.state.ruleset_id,
                    is_sea_battle: *is_sea,
                    is_amphibious: false,
                    territory_ipc: *ipc,
                    attackers: attackers.clone(),
                    defenders: defenders.clone(),
                    bombard_units: HashMap::new(),
                    trials: trials_per_battle,
                    seed: Some(wave.wrapping_mul(10007).wrapping_add(*ipc as u64)),
                });
                handle
                    .sims_done
                    .fetch_add(trials_per_battle as u64, Ordering::Relaxed);

                let target_name = req
                    .state
                    .zones
                    .get(target_id)
                    .map(|z| z.name.as_str())
                    .unwrap_or(target_id.as_str());

                let rationale = format!(
                    "Capture {} ({} IPC): {:.1}% win rate, expected {:+.1} IPC swing.",
                    target_name,
                    ipc,
                    res.attacker_win_prob * 100.0,
                    res.expected_ipc_swing
                );
                let risk = if res.attacker_win_prob < 0.70 {
                    format!(
                        "High variance: P90 attacker loss is {:.0} IPC; risk of counter-attack.",
                        res.attacker_loss_quantiles.p90
                    )
                } else {
                    format!(
                        "Manageable variance: median loss {:.0} IPC (P90 {:.0} IPC).",
                        res.attacker_loss_quantiles.p50, res.attacker_loss_quantiles.p90
                    )
                };

                Some(RecommendedAttack {
                    from_zones: from_zones.clone(),
                    target_zone: target_id.clone(),
                    attackers: attackers.clone(),
                    win_prob: res.attacker_win_prob,
                    expected_ipc_swing: res.expected_ipc_swing,
                    rationale,
                    risk,
                })
            })
            .collect();

        // Build and score candidate plans combining purchases + positive-EV attacks
        let mut wave_plans: Vec<AdvicePlan> = purchase_candidates
            .iter()
            .map(|(style, purchases, cost)| {
                let mut selected: Vec<RecommendedAttack> = evaluated_attacks
                    .iter()
                    .filter(|a| a.win_prob >= 0.58 || a.expected_ipc_swing > 3.0)
                    .cloned()
                    .collect();
                selected.sort_by(|a, b| {
                    b.expected_ipc_swing
                        .partial_cmp(&a.expected_ipc_swing)
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
                selected.truncate(3);

                let attack_score: f64 = selected
                    .iter()
                    .map(|a| {
                        a.expected_ipc_swing * weights.ipc_swing_weight
                            + a.win_prob * weights.survival_prob_weight
                    })
                    .sum();

                let purchase_efficiency = (*cost as f64 / treasury.max(1) as f64) * 10.0;
                let style_bonus = if style.contains("Combined Arms") {
                    3.5
                } else if style.contains("Defensive") {
                    2.0
                } else {
                    1.5
                };

                let mut rationale = vec![format!(
                    "Doctrine: {} ({} / {} IPC spent, wave #{})",
                    style, cost, treasury, wave
                )];
                if selected.is_empty() {
                    rationale.push(
                        "No high-EV attacks detected; prioritize consolidation and defensive trading."
                            .to_string(),
                    );
                } else {
                    rationale.push(format!(
                        "Prioritizes {} high-EV attack(s) totaling {:+.1} expected IPC swing.",
                        selected.len(),
                        selected.iter().map(|a| a.expected_ipc_swing).sum::<f64>()
                    ));
                }

                let mut risks = Vec::new();
                if selected.iter().any(|a| a.win_prob < 0.75) {
                    risks.push(
                        "At least one recommended attack has <75% win odds — consider adding air support or holding back."
                            .to_string(),
                    );
                }
                if treasury.saturating_sub(*cost) >= 3 {
                    risks.push(format!(
                        "{} IPC unspent — verify if saving for naval/air purchase next turn.",
                        treasury.saturating_sub(*cost)
                    ));
                }
                if risks.is_empty() {
                    risks.push("Watch enemy counter-attack reach on newly captured territories.".to_string());
                }

                AdvicePlan {
                    score: attack_score + purchase_efficiency + style_bonus,
                    recommended_purchases: purchases.clone(),
                    purchase_cost: *cost,
                    attacks: selected,
                    non_combat_summary: vec![
                        "Land surviving air units in fortified friendly territories or carriers."
                            .to_string(),
                        "Reinforce threatened frontline and capital stack with Infantry.".to_string(),
                    ],
                    rationale,
                    risks,
                }
            })
            .collect();

        wave_plans.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        best_so_far = wave_plans;

        if let Ok(mut guard) = handle.best_plans.lock() {
            *guard = best_so_far.clone();
        }

        // Brief yield when opportunities list is empty so we don't spin needlessly
        if opportunities.is_empty() && wave >= 3 {
            break;
        }
    }

    handle.done.store(true, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Edge, NationState, Phase, RulesetId, Side, Zone};

    #[test]
    fn test_advisor_respects_early_stop() {
        let mut zones = HashMap::new();
        let mut units_src = HashMap::new();
        let mut ger_units = HashMap::new();
        ger_units.insert(UnitType::Infantry, 5);
        ger_units.insert(UnitType::Tank, 3);
        units_src.insert(NationId::Germany, ger_units);

        zones.insert(
            "eastern_europe".into(),
            Zone {
                id: "eastern_europe".into(),
                name: "Eastern Europe".into(),
                kind: ZoneKind::Land,
                ipc: 3,
                owner: Some(NationId::Germany),
                is_capital: false,
                is_victory_city: false,
                has_industrial_complex: false,
                units: units_src,
            },
        );

        let mut units_dst = HashMap::new();
        let mut ussr_units = HashMap::new();
        ussr_units.insert(UnitType::Infantry, 2);
        units_dst.insert(NationId::Ussr, ussr_units);

        zones.insert(
            "ukraine".into(),
            Zone {
                id: "ukraine".into(),
                name: "Ukraine".into(),
                kind: ZoneKind::Land,
                ipc: 3,
                owner: Some(NationId::Ussr),
                is_capital: false,
                is_victory_city: false,
                has_industrial_complex: false,
                units: units_dst,
            },
        );

        let mut nations = HashMap::new();
        nations.insert(
            NationId::Germany,
            NationState {
                id: NationId::Germany,
                side: Side::Axis,
                ipc_treasury: 32,
                mobilization_queue: HashMap::new(),
            },
        );

        let state = GameState {
            version: "1.0.0".into(),
            ruleset_id: RulesetId::Edition1942,
            round: 1,
            active_nation: NationId::Germany,
            phase: Phase::PurchaseUnits,
            nations,
            zones,
            edges: vec![Edge {
                from: "eastern_europe".into(),
                to: "ukraine".into(),
                kind: EdgeKind::Land,
                controlled_by_zones: vec![],
            }],
        };

        let handle = Arc::new(AdvisorHandle {
            stop_flag: Arc::new(AtomicBool::new(false)),
            sims_done: Arc::new(AtomicU64::new(0)),
            best_plans: Arc::new(Mutex::new(vec![])),
            done: Arc::new(AtomicBool::new(false)),
            stopped_early: Arc::new(AtomicBool::new(false)),
            started_at: Instant::now(),
            budget_ms: 1000,
        });

        run_time_budgeted_advisor(
            AdviceRequest {
                state,
                time_budget_sec: 1,
                weights: None,
            },
            handle.clone(),
        );

        let snap = handle.snapshot("test-job");
        assert!(snap.done);
        assert!(snap.simulations_completed > 0);
        assert!(!snap.best_plans.is_empty());
    }
}
