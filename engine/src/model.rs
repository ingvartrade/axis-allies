use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RulesetId {
    #[serde(rename = "1942")]
    Edition1942,
    Anniversary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NationId {
    Ussr,
    Germany,
    Uk,
    Japan,
    Usa,
    Italy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Axis,
    Allies,
}

impl NationId {
    pub fn side(self) -> Side {
        match self {
            NationId::Germany | NationId::Japan | NationId::Italy => Side::Axis,
            NationId::Ussr | NationId::Uk | NationId::Usa => Side::Allies,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    PurchaseUnits,
    CombatMove,
    ConductCombat,
    NonCombatMove,
    MobilizeNewUnits,
    CollectIncome,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UnitType {
    Infantry,
    Artillery,
    Tank,
    AaGun,
    Fighter,
    Bomber,
    Transport,
    Submarine,
    Destroyer,
    Cruiser,
    Carrier,
    Battleship,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UnitDomain {
    Land,
    Sea,
    Air,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct UnitStats {
    pub unit_type: UnitType,
    pub cost: u32,
    pub attack: u8,
    pub defense: u8,
    pub movement: u8,
    pub hp: u8,
    pub domain: UnitDomain,
    pub can_bombard: bool,
    pub is_sub: bool,
    pub is_destroyer: bool,
    pub is_aa: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ZoneKind {
    Land,
    Sea,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EdgeKind {
    Land,
    Sea,
    Coastal,
    Strait,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Edge {
    pub from: String,
    pub to: String,
    pub kind: EdgeKind,
    #[serde(default)]
    pub controlled_by_zones: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Zone {
    pub id: String,
    pub name: String,
    pub kind: ZoneKind,
    pub ipc: u32,
    pub owner: Option<NationId>,
    #[serde(default)]
    pub is_capital: bool,
    #[serde(default)]
    pub is_victory_city: bool,
    #[serde(default)]
    pub has_industrial_complex: bool,
    #[serde(default)]
    pub units: HashMap<NationId, HashMap<UnitType, u32>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NationState {
    pub id: NationId,
    pub side: Side,
    pub ipc_treasury: u32,
    #[serde(default)]
    pub mobilization_queue: HashMap<UnitType, u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameState {
    pub version: String,
    pub ruleset_id: RulesetId,
    pub round: u32,
    pub active_nation: NationId,
    pub phase: Phase,
    pub nations: HashMap<NationId, NationState>,
    pub zones: HashMap<String, Zone>,
    #[serde(default)]
    pub edges: Vec<Edge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CombatRequest {
    pub ruleset_id: RulesetId,
    pub is_sea_battle: bool,
    #[serde(default)]
    pub is_amphibious: bool,
    #[serde(default)]
    pub territory_ipc: u32,
    pub attackers: HashMap<UnitType, u32>,
    pub defenders: HashMap<UnitType, u32>,
    #[serde(default)]
    pub bombard_units: HashMap<UnitType, u32>,
    #[serde(default = "default_trials")]
    pub trials: u32,
    #[serde(default)]
    pub seed: Option<u64>,
}

fn default_trials() -> u32 {
    5000
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Quantiles {
    pub p10: f64,
    pub p50: f64,
    pub p90: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CombatResult {
    pub trials: u32,
    pub attacker_win_prob: f64,
    pub defender_win_prob: f64,
    pub draw_prob: f64,
    pub avg_attacker_survivors: f64,
    pub avg_defender_survivors: f64,
    pub avg_attacker_ipc_lost: f64,
    pub avg_defender_ipc_lost: f64,
    pub expected_ipc_swing: f64,
    pub attacker_loss_quantiles: Quantiles,
    pub defender_loss_quantiles: Quantiles,
    pub avg_rounds: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoveValidationRequest {
    pub state: GameState,
    pub nation: NationId,
    pub from_zone: String,
    pub to_zone: String,
    pub unit_type: UnitType,
    pub count: u32,
    pub is_combat_move: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoveValidationResult {
    pub valid: bool,
    pub reason: String,
    pub distance: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalWeights {
    pub ipc_swing_weight: f64,
    pub territory_ipc_weight: f64,
    pub capital_threat_weight: f64,
    pub survival_prob_weight: f64,
}

impl Default for EvalWeights {
    fn default() -> Self {
        Self {
            ipc_swing_weight: 1.0,
            territory_ipc_weight: 2.2,
            capital_threat_weight: 3.5,
            survival_prob_weight: 12.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdviceRequest {
    pub state: GameState,
    #[serde(default = "default_budget")]
    pub time_budget_sec: u64,
    #[serde(default)]
    pub weights: Option<EvalWeights>,
}

fn default_budget() -> u64 {
    5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecommendedAttack {
    pub from_zones: Vec<String>,
    pub target_zone: String,
    pub attackers: HashMap<UnitType, u32>,
    pub win_prob: f64,
    pub expected_ipc_swing: f64,
    pub rationale: String,
    pub risk: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdvicePlan {
    pub score: f64,
    pub recommended_purchases: HashMap<UnitType, u32>,
    pub purchase_cost: u32,
    pub attacks: Vec<RecommendedAttack>,
    pub non_combat_summary: Vec<String>,
    pub rationale: Vec<String>,
    pub risks: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdviceJobStatus {
    pub job_id: String,
    pub done: bool,
    pub stopped_early: bool,
    pub elapsed_ms: u64,
    pub budget_ms: u64,
    pub progress_pct: f64,
    pub simulations_completed: u64,
    pub best_plans: Vec<AdvicePlan>,
}
