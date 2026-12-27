import { getUnitCatalog } from '../data/rulesets';
import { CombatRequest, CombatResult, Quantiles, UnitDomain, UnitMap, UnitType } from '../types/game';

interface CombatUnit {
  type: UnitType;
  attack: number;
  defense: number;
  cost: number;
  hp: number;
  domain: UnitDomain;
  isSub?: boolean;
  isDestroyer?: boolean;
  isAa?: boolean;
}

// Fast deterministic PRNG (Mulberry32) for reproducible Monte Carlo trials
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CASUALTY_ORDER: Record<UnitType, number> = {
  infantry: 1,
  artillery: 2,
  submarine: 3,
  tank: 4,
  destroyer: 5,
  fighter: 6,
  cruiser: 7,
  bomber: 8,
  carrier: 9,
  battleship: 10,
  transport: 11,
  aa_gun: 12,
};

function expandUnits(rulesetId: CombatRequest['rulesetId'], map: UnitMap): CombatUnit[] {
  const catalog = getUnitCatalog(rulesetId);
  const out: CombatUnit[] = [];
  for (const [k, count] of Object.entries(map)) {
    const n = count ?? 0;
    if (n <= 0) continue;
    const stats = catalog[k as UnitType];
    if (!stats) continue;
    for (let i = 0; i < n; i++) {
      out.push({
        type: stats.type,
        attack: stats.attack,
        defense: stats.defense,
        cost: stats.cost,
        hp: stats.hp,
        domain: stats.domain,
        isSub: stats.isSub,
        isDestroyer: stats.isDestroyer,
        isAa: stats.isAa,
      });
    }
  }
  return out;
}

function sumIpc(units: CombatUnit[]): number {
  return units.reduce((acc, u) => acc + u.cost, 0);
}

function applyCasualties(units: CombatUnit[], hits: number, onlyAir: boolean): CombatUnit[] {
  if (hits <= 0 || units.length === 0) return units;
  let rem = hits;

  if (onlyAir) {
    units.sort((a, b) => (a.domain === 'air' ? 0 : 1) - (b.domain === 'air' ? 0 : 1) || a.cost - b.cost);
    const kept: CombatUnit[] = [];
    for (const u of units) {
      if (rem > 0 && u.domain === 'air') {
        rem--;
      } else {
        kept.push(u);
      }
    }
    return kept;
  }

  // 1. Absorb hits on undamaged 2-HP Battleships first
  for (const u of units) {
    if (rem <= 0) break;
    if (u.hp > 1) {
      u.hp -= 1;
      rem -= 1;
    }
  }
  if (rem <= 0) return units;

  // 2. Remove cheapest/lowest priority combat units
  units.sort((a, b) => CASUALTY_ORDER[a.type] - CASUALTY_ORDER[b.type] || a.cost - b.cost);
  return units.slice(rem);
}

function computeQuantiles(sorted: number[]): Quantiles {
  if (sorted.length === 0) return { p10: 0, p50: 0, p90: 0 };
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.round((sorted.length - 1) * q))];
  return { p10: pick(0.1), p50: pick(0.5), p90: pick(0.9) };
}

export function simulateCombatLocal(req: CombatRequest): CombatResult {
  const trials = Math.max(100, Math.min(50000, req.trials ?? 3000));
  const rng = mulberry32(req.seed ?? 0x1942a11e);

  const initAtkTemplate = expandUnits(req.rulesetId, req.attackers);
  const initDefTemplate = expandUnits(req.rulesetId, req.defenders);
  const bombardTemplate = req.bombardUnits ? expandUnits(req.rulesetId, req.bombardUnits) : [];

  const initAtkIpc = sumIpc(initAtkTemplate);
  const initDefIpc = sumIpc(initDefTemplate);

  let atkWins = 0;
  let defWins = 0;
  let sumAtkSurv = 0;
  let sumDefSurv = 0;
  let sumAtkIpcLost = 0;
  let sumDefIpcLost = 0;
  let sumRounds = 0;

  const atkLosses: number[] = new Array(trials);
  const defLosses: number[] = new Array(trials);

  const rollHit = (threshold: number) => (threshold > 0 && Math.floor(rng() * 6) + 1 <= threshold ? 1 : 0);

  for (let t = 0; t < trials; t++) {
    let atk = initAtkTemplate.map((u) => ({ ...u }));
    let def = initDefTemplate.map((u) => ({ ...u }));

    // AA Opening fire
    if (!req.isSeaBattle) {
      const aaCount = def.filter((u) => u.isAa).length;
      const airCount = atk.filter((u) => u.domain === 'air').length;
      const shots = Math.min(aaCount * 3, airCount);
      let aaHits = 0;
      for (let i = 0; i < shots; i++) aaHits += rollHit(1);
      atk = applyCasualties(atk, aaHits, true);
    }

    def = def.filter((u) => !u.isAa);

    // Shore bombardment
    if (req.isAmphibious && !req.isSeaBattle && bombardTemplate.length > 0) {
      let bHits = 0;
      for (const b of bombardTemplate) bHits += rollHit(b.attack);
      def = applyCasualties(def, bHits, false);
    }

    let rounds = 0;
    while (atk.length > 0 && def.length > 0 && rounds < 40) {
      const atkHasFire = atk.some((u) => u.attack > 0);
      const defHasFire = def.some((u) => u.defense > 0);
      if (!atkHasFire && !defHasFire) break;
      rounds++;

      const atkHasDd = atk.some((u) => u.isDestroyer);
      const defHasDd = def.some((u) => u.isDestroyer);

      if (req.isSeaBattle) {
        if (!defHasDd) {
          let subHits = 0;
          for (const u of atk) if (u.isSub) subHits += rollHit(u.attack);
          def = applyCasualties(def, subHits, false);
        }
        if (!atkHasDd) {
          let subHits = 0;
          for (const u of def) if (u.isSub) subHits += rollHit(u.defense);
          atk = applyCasualties(atk, subHits, false);
        }
      }

      if (atk.length === 0 || def.length === 0) break;

      let artSupport = atk.filter((u) => u.type === 'artillery').length;
      let atkHits = 0;
      for (const u of atk) {
        if (req.isSeaBattle && u.isSub && !defHasDd) continue;
        let eff = u.attack;
        if (u.type === 'infantry' && artSupport > 0) {
          eff += 1;
          artSupport--;
        }
        atkHits += rollHit(eff);
      }

      let defHits = 0;
      for (const u of def) {
        if (req.isSeaBattle && u.isSub && !atkHasDd) continue;
        defHits += rollHit(u.defense);
      }

      def = applyCasualties(def, atkHits, false);
      atk = applyCasualties(atk, defHits, false);
    }

    const atkCanTake = req.isSeaBattle ? atk.length > 0 : atk.some((u) => u.domain === 'land');
    const atkWon = def.length === 0 && atkCanTake;
    const defWon = atk.length === 0 && def.length > 0;

    if (atkWon) atkWins++;
    else if (defWon) defWins++;

    const atkLost = Math.max(0, initAtkIpc - sumIpc(atk));
    const defLost = Math.max(0, initDefIpc - sumIpc(def));

    sumAtkSurv += atk.length;
    sumDefSurv += def.length;
    sumAtkIpcLost += atkLost;
    sumDefIpcLost += defLost;
    sumRounds += rounds;
    atkLosses[t] = atkLost;
    defLosses[t] = defLost;
  }

  atkLosses.sort((a, b) => a - b);
  defLosses.sort((a, b) => a - b);

  const attackerWinProb = atkWins / trials;
  const defenderWinProb = defWins / trials;
  const drawProb = Math.max(0, 1 - attackerWinProb - defenderWinProb);
  const avgAttackerIpcLost = sumAtkIpcLost / trials;
  const avgDefenderIpcLost = sumDefIpcLost / trials;
  const expectedIpcSwing =
    avgDefenderIpcLost - avgAttackerIpcLost + attackerWinProb * (req.territoryIpc || 0) * 2;

  return {
    trials,
    attackerWinProb,
    defenderWinProb,
    drawProb,
    avgAttackerSurvivors: sumAtkSurv / trials,
    avgDefenderSurvivors: sumDefSurv / trials,
    avgAttackerIpcLost,
    avgDefenderIpcLost,
    expectedIpcSwing,
    attackerLossQuantiles: computeQuantiles(atkLosses),
    defenderLossQuantiles: computeQuantiles(defLosses),
    avgRounds: sumRounds / trials,
    engineUsed: 'local-ts',
  };
}
