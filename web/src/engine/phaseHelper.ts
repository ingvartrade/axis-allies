import { getUnitCatalog, NATION_META } from '../data/rulesets';
import { GameState, NationId, UnitMap, UnitType } from '../types/game';
import { simulateCombatLocal } from './combat';

export interface SuggestedPurchase {
  style: string;
  units: UnitMap;
  cost: number;
  reason: string;
}

export interface SuggestedCombatMove {
  fromZoneId: string;
  toZoneId: string;
  units: UnitMap;
  defenders: UnitMap;
  winProb: number;
  ipcSwing: number;
  reason: string;
}

export interface SuggestedNonCombatMove {
  fromZoneId: string;
  toZoneId: string;
  units: UnitMap;
  reason: string;
}

export interface ActiveBattle {
  zoneId: string;
  attackers: UnitMap;
  defenders: UnitMap;
  winProb: number;
  ipcSwing: number;
}

function buildAdj(state: GameState): Record<string, string[]> {
  const adj: Record<string, string[]> = {};
  for (const e of state.edges) {
    (adj[e.from] ??= []).push(e.to);
    (adj[e.to] ??= []).push(e.from);
  }
  return adj;
}

export function getSuggestedPurchase(state: GameState): SuggestedPurchase {
  const nation = state.activeNation;
  const treasury = state.nations[nation]?.ipcTreasury ?? 0;
  const cat = getUnitCatalog(state.rulesetId);
  const units: UnitMap = {};
  let rem = treasury;

  const isNaval = nation === 'uk' || nation === 'usa' || nation === 'japan';

  const isRu = state.config?.language === 'ru';

  if (treasury < cat.infantry.cost) {
    return {
      style: isRu ? 'Копить IPC' : 'Save IPC',
      units: {},
      cost: 0,
      reason: isRu ? 'Недостаточно IPC даже на 1 пехоту — сохраните казну.' : 'Not enough IPC for 1 infantry — save treasury.',
    };
  }

  if (isNaval && rem >= cat.destroyer.cost + cat.transport.cost) {
    units.destroyer = 1;
    units.transport = 1;
    rem -= cat.destroyer.cost + cat.transport.cost;
    const inf = Math.floor(rem / cat.infantry.cost);
    if (inf > 0) {
      units.infantry = inf;
      rem -= inf * cat.infantry.cost;
    }
    return {
      style: isRu ? 'Морской десант и прикрытие' : 'Naval Projection & Escort',
      units,
      cost: treasury - rem,
      reason: isRu
        ? `Для морской державы (${NATION_META[nation].short}) транспорт + эсминец дают проекцию силы и защиту флота.`
        : `For naval power (${NATION_META[nation].short}), Transport + Destroyer enable amphibious reach and fleet screening.`,
    };
  }

  // Combined arms land build: Artillery + Infantry + Tank
  if (state.rulesetId !== '1941' && rem >= cat.infantry.cost + cat.artillery.cost) {
    const pairs = Math.floor(rem / 2 / (cat.infantry.cost + cat.artillery.cost));
    if (pairs > 0) {
      units.infantry = pairs;
      units.artillery = pairs;
      rem -= pairs * (cat.infantry.cost + cat.artillery.cost);
    }
  }
  if (rem >= cat.tank.cost * 2) {
    const tanks = Math.floor((rem * 0.45) / cat.tank.cost);
    if (tanks > 0) {
      units.tank = tanks;
      rem -= tanks * cat.tank.cost;
    }
  }
  const extraInf = Math.floor(rem / cat.infantry.cost);
  if (extraInf > 0) {
    units.infantry = (units.infantry ?? 0) + extraInf;
    rem -= extraInf * cat.infantry.cost;
  }

  return {
    style: isRu ? 'Сбалансированный ударный кулак' : 'Balanced Combined Arms',
    units,
    cost: treasury - rem,
    reason: isRu
      ? `Оптимальное соотношение живучести (пехота) и ударной мощи на ${treasury} IPC.`
      : `Optimal mix of infantry fodder and offensive punch for ${treasury} IPC.`,
  };
}

export function getSuggestedCombatMoves(state: GameState): SuggestedCombatMove[] {
  const nation = state.activeNation;
  const mySide = NATION_META[nation].side;
  const adj = buildAdj(state);
  const proposals: SuggestedCombatMove[] = [];
  const usedFrom = new Set<string>();

  for (const z of Object.values(state.zones)) {
    // Check if enemy-held or has enemy units
    const defenders: UnitMap = {};
    let defCount = 0;
    for (const [nId, uMap] of Object.entries(z.units)) {
      if (NATION_META[nId as NationId]?.side !== mySide && uMap) {
        for (const [ut, cnt] of Object.entries(uMap)) {
          if ((cnt ?? 0) > 0) {
            defenders[ut as UnitType] = (defenders[ut as UnitType] ?? 0) + (cnt ?? 0);
            defCount += cnt ?? 0;
          }
        }
      }
    }
    const isEnemyOwner = z.owner !== null && NATION_META[z.owner].side !== mySide;
    if (defCount === 0 && !isEnemyOwner) continue;

    // Find best adjacent friendly source with matching domain units
    for (const nb of adj[z.id] ?? []) {
      if (usedFrom.has(nb)) continue;
      const src = state.zones[nb];
      if (!src) continue;
      if (z.kind === 'land' && src.kind !== 'land') continue;
      if (z.kind === 'sea' && src.kind !== 'sea') continue;

      const myUnits = src.units[nation];
      if (!myUnits) continue;

      const attackers: UnitMap = {};
      let atkCount = 0;
      for (const [ut, cnt] of Object.entries(myUnits)) {
        if ((cnt ?? 0) <= 0 || ut === 'aa_gun' || ut === 'transport') continue;
        // Leave half infantry if src is capital
        const usable = src.isCapital && ut === 'infantry' ? Math.floor((cnt ?? 0) / 2) : (cnt ?? 0);
        if (usable > 0) {
          attackers[ut as UnitType] = usable;
          atkCount += usable;
        }
      }
      if (atkCount === 0) continue;

      const sim = simulateCombatLocal({
        rulesetId: state.rulesetId,
        isSeaBattle: z.kind === 'sea',
        territoryIpc: z.ipc,
        attackers,
        defenders,
        trials: 400,
        seed: 1942 + z.ipc,
      });

      if (sim.attackerWinProb >= 0.55 || sim.expectedIpcSwing > 2) {
        usedFrom.add(nb);
        proposals.push({
          fromZoneId: nb,
          toZoneId: z.id,
          units: attackers,
          defenders,
          winProb: sim.attackerWinProb,
          ipcSwing: sim.expectedIpcSwing,
          reason:
            state.config?.language === 'ru'
              ? `Шанс захвата ${Math.round(sim.attackerWinProb * 100)}%, размен ${sim.expectedIpcSwing >= 0 ? '+' : ''}${sim.expectedIpcSwing.toFixed(1)} IPC.`
              : `Capture odds ${Math.round(sim.attackerWinProb * 100)}%, expected swing ${sim.expectedIpcSwing >= 0 ? '+' : ''}${sim.expectedIpcSwing.toFixed(1)} IPC.`,
        });
        break;
      }
    }
  }

  return proposals.sort((a, b) => b.ipcSwing - a.ipcSwing).slice(0, 4);
}

export function getActiveBattles(state: GameState): ActiveBattle[] {
  const nation = state.activeNation;
  const mySide = NATION_META[nation].side;
  const battles: ActiveBattle[] = [];

  for (const z of Object.values(state.zones)) {
    const attackers: UnitMap = {};
    const defenders: UnitMap = {};
    let atkN = 0;
    let defN = 0;

    for (const [nId, uMap] of Object.entries(z.units)) {
      if (!uMap) continue;
      const side = NATION_META[nId as NationId]?.side;
      for (const [ut, cnt] of Object.entries(uMap)) {
        if ((cnt ?? 0) <= 0) continue;
        if (side === mySide) {
          attackers[ut as UnitType] = (attackers[ut as UnitType] ?? 0) + (cnt ?? 0);
          atkN += cnt ?? 0;
        } else {
          defenders[ut as UnitType] = (defenders[ut as UnitType] ?? 0) + (cnt ?? 0);
          defN += cnt ?? 0;
        }
      }
    }

    if (atkN > 0 && defN > 0) {
      const sim = simulateCombatLocal({
        rulesetId: state.rulesetId,
        isSeaBattle: z.kind === 'sea',
        territoryIpc: z.ipc,
        attackers,
        defenders,
        trials: 500,
        seed: 777 + z.ipc,
      });
      battles.push({
        zoneId: z.id,
        attackers,
        defenders,
        winProb: sim.attackerWinProb,
        ipcSwing: sim.expectedIpcSwing,
      });
    }
  }

  return battles;
}

export function getSuggestedNonCombatMoves(state: GameState): SuggestedNonCombatMove[] {
  const nation = state.activeNation;
  const mySide = NATION_META[nation].side;
  const adj = buildAdj(state);
  const moves: SuggestedNonCombatMove[] = [];

  // Find friendly rear zones with land units adjacent to a higher-IPC friendly frontline/capital
  for (const z of Object.values(state.zones)) {
    if (z.kind !== 'land' || z.isCapital) continue;
    const myUnits = z.units[nation];
    if (!myUnits) continue;
    const inf = myUnits.infantry ?? 0;
    if (inf <= 1) continue;

    // Check if z has no enemy neighbors (it's a rear sector)
    const neighbors = adj[z.id] ?? [];
    const hasEnemyNb = neighbors.some((nb) => {
      const nz = state.zones[nb];
      return nz?.owner && NATION_META[nz.owner].side !== mySide;
    });
    if (hasEnemyNb) continue;

    // Find a friendly neighbor closer to capital or frontline
    const dest = neighbors
      .map((nb) => state.zones[nb])
      .find((nz) => nz && nz.kind === 'land' && nz.owner === nation && (nz.isCapital || nz.ipc >= z.ipc));

    if (dest) {
      moves.push({
        fromZoneId: z.id,
        toZoneId: dest.id,
        units: { infantry: Math.max(1, inf - 1) },
        reason:
          state.config?.language === 'ru'
            ? `Подтянуть резерв из тыла (${z.name}) на усиление ${dest.name}.`
            : `Pull rear reserves from ${z.name} forward to reinforce ${dest.name}.`,
      });
    }
  }

  return moves.slice(0, 3);
}

export function getRecommendedMobilizeZone(state: GameState): { zoneId: string; reason: string } | null {
  const nation = state.activeNation;
  const factories = Object.values(state.zones).filter(
    (z) => z.kind === 'land' && z.owner === nation && z.hasIndustrialComplex
  );
  if (factories.length === 0) return null;

  // Prefer capital factory or highest-IPC factory
  factories.sort((a, b) => (b.isCapital ? 1 : 0) - (a.isCapital ? 1 : 0) || b.ipc - a.ipc);
  const best = factories[0];
  const isRu = state.config?.language === 'ru';
  return {
    zoneId: best.id,
    reason: best.isCapital
      ? isRu
        ? `Столичный завод ${best.name} (лимит ${best.ipc} юн.) — максимальная защита центра.`
        : `Capital Industrial Complex ${best.name} (cap ${best.ipc}) — strongest central defense & flexibility.`
      : isRu
        ? `Крупнейший завод ${best.name} (лимит ${best.ipc} юн.) ближе к фронту.`
        : `Frontline Industrial Complex ${best.name} (cap ${best.ipc}) closest to active theater.`,
  };
}
