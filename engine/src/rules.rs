use crate::model::{
    EdgeKind, MoveValidationRequest, MoveValidationResult, NationId, RulesetId, UnitDomain,
    UnitStats, UnitType, ZoneKind,
};
use std::collections::{HashMap, HashSet, VecDeque};

pub fn unit_stats(ruleset: RulesetId, unit: UnitType) -> UnitStats {
    // 1942 Second Edition & Anniversary Edition core values
    // Differences: Cruiser/Tank/Bomber costs vary slightly between editions
    let tank_cost = match ruleset {
        RulesetId::Edition1942 => 6,
        RulesetId::Anniversary => 5,
    };
    let battleship_cost = 20;
    let carrier_cost = 14;
    let cruiser_cost = 12;

    match unit {
        UnitType::Infantry => UnitStats {
            unit_type: unit,
            cost: 3,
            attack: 1,
            defense: 2,
            movement: 1,
            hp: 1,
            domain: UnitDomain::Land,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Artillery => UnitStats {
            unit_type: unit,
            cost: 4,
            attack: 2,
            defense: 2,
            movement: 1,
            hp: 1,
            domain: UnitDomain::Land,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Tank => UnitStats {
            unit_type: unit,
            cost: tank_cost,
            attack: 3,
            defense: 3,
            movement: 2,
            hp: 1,
            domain: UnitDomain::Land,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::AaGun => UnitStats {
            unit_type: unit,
            cost: 5,
            attack: 0,
            defense: 0,
            movement: 1,
            hp: 1,
            domain: UnitDomain::Land,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: true,
        },
        UnitType::Fighter => UnitStats {
            unit_type: unit,
            cost: 10,
            attack: 3,
            defense: 4,
            movement: 4,
            hp: 1,
            domain: UnitDomain::Air,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Bomber => UnitStats {
            unit_type: unit,
            cost: 12,
            attack: 4,
            defense: 1,
            movement: 6,
            hp: 1,
            domain: UnitDomain::Air,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Transport => UnitStats {
            unit_type: unit,
            cost: 7,
            attack: 0,
            defense: 0,
            movement: 2,
            hp: 1,
            domain: UnitDomain::Sea,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Submarine => UnitStats {
            unit_type: unit,
            cost: 6,
            attack: 2,
            defense: 1,
            movement: 2,
            hp: 1,
            domain: UnitDomain::Sea,
            can_bombard: false,
            is_sub: true,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Destroyer => UnitStats {
            unit_type: unit,
            cost: 8,
            attack: 2,
            defense: 2,
            movement: 2,
            hp: 1,
            domain: UnitDomain::Sea,
            can_bombard: false,
            is_sub: false,
            is_destroyer: true,
            is_aa: false,
        },
        UnitType::Cruiser => UnitStats {
            unit_type: unit,
            cost: cruiser_cost,
            attack: 3,
            defense: 3,
            movement: 2,
            hp: 1,
            domain: UnitDomain::Sea,
            can_bombard: true,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Carrier => UnitStats {
            unit_type: unit,
            cost: carrier_cost,
            attack: 1,
            defense: 2,
            movement: 2,
            hp: 1,
            domain: UnitDomain::Sea,
            can_bombard: false,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
        UnitType::Battleship => UnitStats {
            unit_type: unit,
            cost: battleship_cost,
            attack: 4,
            defense: 4,
            movement: 2,
            hp: 2,
            domain: UnitDomain::Sea,
            can_bombard: true,
            is_sub: false,
            is_destroyer: false,
            is_aa: false,
        },
    }
}

pub fn turn_order(ruleset: RulesetId) -> Vec<NationId> {
    match ruleset {
        RulesetId::Edition1942 => vec![
            NationId::Ussr,
            NationId::Germany,
            NationId::Uk,
            NationId::Japan,
            NationId::Usa,
        ],
        RulesetId::Anniversary => vec![
            NationId::Ussr,
            NationId::Germany,
            NationId::Uk,
            NationId::Japan,
            NationId::Usa,
            NationId::Italy,
        ],
    }
}

/// Validates whether `count` units of `unit_type` belonging to `nation` can move from `from_zone` to `to_zone`.
pub fn validate_move(req: &MoveValidationRequest) -> MoveValidationResult {
    if req.count == 0 {
        return MoveValidationResult {
            valid: false,
            reason: "Unit count must be at least 1.".into(),
            distance: None,
        };
    }

    let from_zone = match req.state.zones.get(&req.from_zone) {
        Some(z) => z,
        None => {
            return MoveValidationResult {
                valid: false,
                reason: format!("Unknown source zone '{}'.", req.from_zone),
                distance: None,
            }
        }
    };

    let to_zone = match req.state.zones.get(&req.to_zone) {
        Some(z) => z,
        None => {
            return MoveValidationResult {
                valid: false,
                reason: format!("Unknown destination zone '{}'.", req.to_zone),
                distance: None,
            }
        }
    };

    let available = from_zone
        .units
        .get(&req.nation)
        .and_then(|m| m.get(&req.unit_type))
        .copied()
        .unwrap_or(0);

    if available < req.count {
        return MoveValidationResult {
            valid: false,
            reason: format!(
                "Insufficient {:?} in {}: have {}, requested {}.",
                req.unit_type, from_zone.name, available, req.count
            ),
            distance: None,
        };
    }

    let stats = unit_stats(req.state.ruleset_id, req.unit_type);
    if stats.is_aa && req.is_combat_move {
        return MoveValidationResult {
            valid: false,
            reason: "AA Guns cannot move during Combat Move.".into(),
            distance: None,
        };
    }

    // Domain compatibility on destination
    match (stats.domain, to_zone.kind) {
        (UnitDomain::Land, ZoneKind::Sea) => {
            return MoveValidationResult {
                valid: false,
                reason: "Land units must load onto a transport to enter a sea zone.".into(),
                distance: None,
            }
        }
        (UnitDomain::Sea, ZoneKind::Land) => {
            return MoveValidationResult {
                valid: false,
                reason: "Naval units cannot enter land territories.".into(),
                distance: None,
            }
        }
        _ => {}
    }

    // Build adjacency list respecting straits and unit domain
    let mut adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for edge in &req.state.edges {
        let allowed = match stats.domain {
            UnitDomain::Land => edge.kind == EdgeKind::Land,
            UnitDomain::Sea => {
                if edge.kind == EdgeKind::Sea {
                    true
                } else if edge.kind == EdgeKind::Strait {
                    // Strait requires friendly control of all controlling land zones
                    edge.controlled_by_zones.iter().all(|cz| {
                        req.state
                            .zones
                            .get(cz)
                            .and_then(|z| z.owner)
                            .map(|owner| owner.side() == req.nation.side())
                            .unwrap_or(false)
                    })
                } else {
                    false
                }
            }
            UnitDomain::Air => true, // Air crosses land, sea, coastal, and straits
        };
        if allowed {
            adj.entry(edge.from.as_str()).or_default().push(edge.to.as_str());
            adj.entry(edge.to.as_str()).or_default().push(edge.from.as_str());
        }
    }

    // BFS up to unit movement allowance
    let max_dist = if stats.domain == UnitDomain::Air && req.is_combat_move {
        // Reserve at least 1 movement to land safely after combat
        stats.movement.saturating_sub(1)
    } else {
        stats.movement
    };

    let mut visited: HashSet<&str> = HashSet::new();
    let mut queue: VecDeque<(&str, u8)> = VecDeque::new();
    visited.insert(req.from_zone.as_str());
    queue.push_back((req.from_zone.as_str(), 0));

    while let Some((curr, dist)) = queue.pop_front() {
        if curr == req.to_zone.as_str() {
            return MoveValidationResult {
                valid: true,
                reason: "Move is legal.".into(),
                distance: Some(dist),
            };
        }
        if dist >= max_dist {
            continue;
        }
        if let Some(neighbors) = adj.get(curr) {
            for &next in neighbors {
                if !visited.contains(next) {
                    visited.insert(next);
                    queue.push_back((next, dist + 1));
                }
            }
        }
    }

    MoveValidationResult {
        valid: false,
        reason: format!(
            "{} is out of range ({} max move) or blocked by enemy-controlled strait.",
            to_zone.name, max_dist
        ),
        distance: None,
    }
}
