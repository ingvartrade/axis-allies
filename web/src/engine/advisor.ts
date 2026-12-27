import { getUnitCatalog, NATION_META } from '../data/rulesets';
import { AdvicePlan, AdviceProgress, GameState, NationId, RecommendedAttack, UnitMap, UnitType } from '../types/game';
import { simulateCombatLocal } from './combat';

function buildAdjacency(state: GameState): Record<string, string[]> {
  const adj: Record<string, string[]> = {};
  for (const e of state.edges) {
    if (e.kind === 'land' || e.kind === 'sea' || e.kind === 'coastal') {
      (adj[e.from] ??= []).push(e.to);
      (adj[e.to] ??= []).push(e.from);
    }
  }
  return adj;
}

function gatherUnitsBySide(
  state: GameState,
  zoneIds: string[],
  targetSide: 'axis' | 'allies',
  excludeAa = true
): UnitMap {
  const out: UnitMap = {};
  for (const zId of zoneIds) {
    const z = state.zones[zId];
    if (!z) continue;
    for (const [nId, uMap] of Object.entries(z.units)) {
      if (NATION_META[nId as NationId]?.side !== targetSide || !uMap) continue;
      for (const [ut, cnt] of Object.entries(uMap)) {
        if ((cnt ?? 0) <= 0) continue;
        if (excludeAa && (ut === 'aa_gun' || ut === 'transport')) continue;
        out[ut as UnitType] = (out[ut as UnitType] ?? 0) + (cnt ?? 0);
      }
    }
  }
  return out;
}

function sumUnits(m: UnitMap): number {
  return Object.values(m).reduce((s, c) => s + (c ?? 0), 0);
}

/**
 * Computes whether the active nation's capital is currently threatened by adjacent enemy stacks.
 */
function assessCapitalThreat(state: GameState, nation: NationId, adj: Record<string, string[]>) {
  const mySide = NATION_META[nation].side;
  const enemySide = mySide === 'axis' ? 'allies' : 'axis';
  const capital = Object.values(state.zones).find((z) => z.isCapital && z.owner === nation);
  if (!capital) return { capitalId: null, threatened: false, enemyStrength: 0, ownDefenders: 0 };

  const enemyAdjacent = gatherUnitsBySide(state, adj[capital.id] ?? [], enemySide, true);
  const ownDefenders = gatherUnitsBySide(state, [capital.id], mySide, false);
  const enemyCount = sumUnits(enemyAdjacent);
  const ownCount = sumUnits(ownDefenders);

  return {
    capitalId: capital.id,
    threatened: enemyCount > 0 && enemyCount >= ownCount * 0.65,
    enemyStrength: enemyCount,
    ownDefenders: ownCount,
  };
}

/**
 * Generates doctrine-aware purchase mixes accounting for Capital threat and naval vs land powers.
 */
function generatePurchaseCandidates(
  state: GameState,
  treasury: number,
  capitalThreatened: boolean
) {
  const cat = getUnitCatalog(state.rulesetId);
  const infC = cat.infantry.cost;
  const artC = cat.artillery.cost;
  const tnkC = cat.tank.cost;
  const ftrC = cat.fighter.cost;
  const ddC = cat.destroyer.cost;
  const trnC = cat.transport.cost;

  const isNavalPower = state.activeNation === 'uk' || state.activeNation === 'usa' || state.activeNation === 'japan';
  const list: Array<{ style: string; purchases: UnitMap; cost: number; bonus: number }> = [];

  // 1. Defensive Wall (best when capital is under threat)
  {
    const inf = Math.floor(treasury / infC);
    list.push({
      style: 'Defensive Infantry Wall',
      purchases: inf > 0 ? { infantry: inf } : {},
      cost: inf * infC,
      bonus: capitalThreatened ? 6.5 : 2.0,
    });
  }

  // 2. Combined Arms (Infantry + Artillery 1:1 + Tanks — optimal land IPC efficiency)
  {
    let rem = treasury;
    const p: UnitMap = {};
    const pairs = Math.floor(rem / 2 / (infC + artC));
    if (pairs > 0) {
      p.infantry = pairs;
      p.artillery = pairs;
      rem -= pairs * (infC + artC);
    }
    const tanks = Math.floor(rem / tnkC);
    if (tanks > 0) {
      p.tank = tanks;
      rem -= tanks * tnkC;
    }
    const extraInf = Math.floor(rem / infC);
    if (extraInf > 0) {
      p.infantry = (p.infantry ?? 0) + extraInf;
      rem -= extraInf * infC;
    }
    list.push({
      style: 'Combined Arms Push',
      purchases: p,
      cost: treasury - rem,
      bonus: capitalThreatened ? 3.5 : 5.0,
    });
  }

  // 3. Air-Mobile Strike (Fighters don't die in dead-zone trades because they land back!)
  if (treasury >= ftrC) {
    let rem = treasury;
    const ftr = Math.max(1, Math.floor(rem / (ftrC * 2)));
    rem -= ftr * ftrC;
    const inf = Math.floor(rem / infC);
    rem -= inf * infC;
    list.push({
      style: 'Air-Mobile Flexibility',
      purchases: { fighter: ftr, ...(inf > 0 ? { infantry: inf } : {}) },
      cost: treasury - rem,
      bonus: 3.8,
    });
  }

  // 4. Naval Projection (for UK / USA / Japan)
  if (isNavalPower && treasury >= ddC + trnC) {
    let rem = treasury;
    const p: UnitMap = { destroyer: 1, transport: 1 };
    rem -= ddC + trnC;
    const inf = Math.floor(rem / infC);
    if (inf > 0) {
      p.infantry = inf;
      rem -= inf * infC;
    }
    list.push({
      style: 'Naval Projection (DD + TRN + INF)',
      purchases: p,
      cost: treasury - rem,
      bonus: 4.5,
    });
  }

  return list;
}

/**
 * Selects non-overlapping, capital-safe attack opportunities with 2-ply counter-attack evaluation.
 */
function findSafeAttackOpportunities(
  state: GameState,
  nation: NationId,
  adj: Record<string, string[]>,
  capitalInfo: ReturnType<typeof assessCapitalThreat>
) {
  const mySide = NATION_META[nation].side;
  const enemySide = mySide === 'axis' ? 'allies' : 'axis';

  // Available mutable pool per source zone so we NEVER double-count units across 2 battles
  const availablePool: Record<string, UnitMap> = {};
  for (const z of Object.values(state.zones)) {
    const myUnits = z.units[nation];
    if (!myUnits) continue;
    const pool: UnitMap = {};
    for (const [ut, cnt] of Object.entries(myUnits)) {
      if ((cnt ?? 0) <= 0 || ut === 'aa_gun' || ut === 'transport') continue;
      // Capital safety reserve: if this is our threatened capital, keep at least half of Infantry home!
      if (z.id === capitalInfo.capitalId && capitalInfo.threatened && ut === 'infantry') {
        const keep = Math.ceil((cnt ?? 0) * 0.5);
        const usable = Math.max(0, (cnt ?? 0) - keep);
        if (usable > 0) pool[ut as UnitType] = usable;
      } else {
        pool[ut as UnitType] = cnt;
      }
    }
    if (Object.keys(pool).length > 0) {
      availablePool[z.id] = pool;
    }
  }

  const rawTargets: Array<{
    targetId: string;
    targetName: string;
    isSea: boolean;
    ipc: number;
    defenders: UnitMap;
    enemyCounterStack: UnitMap;
    adjacentSources: string[];
  }> = [];

  for (const zone of Object.values(state.zones)) {
    const defenders = gatherUnitsBySide(state, [zone.id], enemySide, false);
    const isEnemyOwned = zone.owner !== null && NATION_META[zone.owner].side !== mySide;
    if (sumUnits(defenders) === 0 && !isEnemyOwned) continue;

    const neighbors = adj[zone.id] ?? [];
    const adjacentSources = neighbors.filter((nb) => availablePool[nb] && sumUnits(availablePool[nb]) > 0);
    if (adjacentSources.length === 0) continue;

    // 2-Ply Lookahead: enemy units in adjacent territories that can counter-attack if we capture `zone`
    const enemyCounterStack = gatherUnitsBySide(
      state,
      neighbors.filter((nb) => nb !== zone.id),
      enemySide,
      true
    );

    rawTargets.push({
      targetId: zone.id,
      targetName: zone.name,
      isSea: zone.kind === 'sea',
      ipc: zone.ipc,
      defenders,
      enemyCounterStack,
      adjacentSources,
    });
  }

  // Sort targets by strategic value (IPC value + weak defender ratio)
  rawTargets.sort((a, b) => b.ipc * 2 - sumUnits(b.defenders) - (a.ipc * 2 - sumUnits(a.defenders)));

  return { rawTargets, availablePool };
}

/**
 * Progressive, time-budgeted strategic advisor with:
 * - Capital safety reserve (never strips threatened capitals)
 * - Non-overlapping unit allocation across battles
 * - 2-ply counter-attack Monte Carlo (detects Dead-Zone traps!)
 * - Allied cooperation hints when `assistAllies` is enabled
 */
export async function runLocalTimeBudgetedAdvisor(
  state: GameState,
  timeBudgetSec: number,
  signal: { stopped: boolean },
  onProgress: (progress: AdviceProgress) => void
): Promise<AdviceProgress> {
  const budgetMs = Math.max(1, Math.min(300, timeBudgetSec)) * 1000;
  const startedAt = performance.now();
  const nation = state.activeNation;
  const treasury = state.nations[nation]?.ipcTreasury ?? 0;
  const adj = buildAdjacency(state);
  const capitalInfo = assessCapitalThreat(state, nation, adj);
  const purchases = generatePurchaseCandidates(state, treasury, capitalInfo.threatened);

  let wave = 0;
  let simsCompleted = 0;
  let bestPlans: AdvicePlan[] = [];

  while (performance.now() - startedAt < budgetMs) {
    if (signal.stopped) break;
    wave++;
    const trialsPerBattle = wave === 1 ? 300 : 800;

    const { rawTargets, availablePool } = findSafeAttackOpportunities(state, nation, adj, capitalInfo);
    const evaluatedAttacks: RecommendedAttack[] = [];

    for (const target of rawTargets) {
      if (signal.stopped) break;

      // Collect non-overlapping attackers from remaining pool
      const attackers: UnitMap = {};
      const usedSources: string[] = [];
      for (const src of target.adjacentSources) {
        const pool = availablePool[src];
        if (!pool || sumUnits(pool) === 0) continue;
        usedSources.push(src);
        for (const [ut, cnt] of Object.entries(pool)) {
          if ((cnt ?? 0) > 0) {
            attackers[ut as UnitType] = (attackers[ut as UnitType] ?? 0) + (cnt ?? 0);
          }
        }
      }

      if (sumUnits(attackers) === 0) continue;

      // Ply 1: Primary Attack Monte Carlo
      const res = simulateCombatLocal({
        rulesetId: state.rulesetId,
        isSeaBattle: target.isSea,
        territoryIpc: target.ipc,
        attackers,
        defenders: target.defenders,
        trials: trialsPerBattle,
        seed: wave * 7919 + target.ipc * 31,
      });
      simsCompleted += trialsPerBattle;

      // Ply 2: Counter-Attack Lookahead against expected surviving land units
      let counterRiskProb = 0;
      let isDeadZoneTrade = false;
      if (res.attackerWinProb >= 0.5 && sumUnits(target.enemyCounterStack) > 0) {
        // Approximate surviving land defenders (air units retreat on Non-Combat!)
        const survLandCount = Math.max(1, Math.round(res.avgAttackerSurvivors - (attackers.fighter ?? 0) - (attackers.bomber ?? 0)));
        const survStack: UnitMap = { infantry: Math.max(1, Math.floor(survLandCount * 0.6)), tank: Math.max(0, survLandCount - Math.floor(survLandCount * 0.6)) };
        const counterRes = simulateCombatLocal({
          rulesetId: state.rulesetId,
          isSeaBattle: target.isSea,
          territoryIpc: target.ipc,
          attackers: target.enemyCounterStack,
          defenders: survStack,
          trials: Math.min(300, trialsPerBattle),
          seed: wave * 3571 + target.ipc * 17,
        });
        simsCompleted += Math.min(300, trialsPerBattle);
        counterRiskProb = counterRes.attackerWinProb;
        isDeadZoneTrade = counterRiskProb >= 0.65;
      }

      // Penalize net EV if our expensive surviving stack gets wiped in a Dead Zone
      const adjustedSwing = isDeadZoneTrade
        ? res.expectedIpcSwing - counterRiskProb * 5.0
        : res.expectedIpcSwing;

      if (res.attackerWinProb >= 0.58 || adjustedSwing > 2.5) {
        // Reserve these source units so subsequent attacks don't double-count them!
        for (const src of usedSources) {
          availablePool[src] = {};
        }

        const isRu = state.config?.language === 'ru';
        const rationale = isDeadZoneTrade
          ? isRu
            ? `Разменная зона ${target.targetName} (${target.ipc} IPC): ${(res.attackerWinProb * 100).toFixed(0)}% захват, но враг может отбить (${(counterRiskProb * 100).toFixed(0)}%) — атакуйте минимальной пехотой + авиацией.`
            : `Dead-zone trade ${target.targetName} (${target.ipc} IPC): ${(res.attackerWinProb * 100).toFixed(0)}% capture, but enemy counter-attack is ${(counterRiskProb * 100).toFixed(0)}% — trade lightly with infantry + air.`
          : isRu
            ? `Захват и удержание ${target.targetName} (${target.ipc} IPC): ${(res.attackerWinProb * 100).toFixed(0)}% победа, чистый размен ${adjustedSwing >= 0 ? '+' : ''}${adjustedSwing.toFixed(1)} IPC.`
            : `Capture & hold ${target.targetName} (${target.ipc} IPC): ${(res.attackerWinProb * 100).toFixed(0)}% win rate, net swing ${adjustedSwing >= 0 ? '+' : ''}${adjustedSwing.toFixed(1)} IPC.`;

        const risk = isDeadZoneTrade
          ? isRu
            ? `ВНИМАНИЕ (2-ply контратака): шанс отбития ${(counterRiskProb * 100).toFixed(0)}%. Не оставляйте дорогие танки без прикрытия!`
            : `WARNING (2-ply counter-attack): ${(counterRiskProb * 100).toFixed(0)}% recapture risk. Do not expose expensive armor!`
          : isRu
            ? `Риск контратаки: ${(counterRiskProb * 100).toFixed(0)}%. Потери P50/P90: ${res.attackerLossQuantiles.p50.toFixed(0)}/${res.attackerLossQuantiles.p90.toFixed(0)} IPC.`
            : `Counter-attack risk: ${(counterRiskProb * 100).toFixed(0)}%. Attacker loss P50/P90: ${res.attackerLossQuantiles.p50.toFixed(0)}/${res.attackerLossQuantiles.p90.toFixed(0)} IPC.`;

        evaluatedAttacks.push({
          fromZones: usedSources,
          targetZone: target.targetId,
          attackers,
          winProb: res.attackerWinProb,
          expectedIpcSwing: adjustedSwing,
          counterAttackRiskProb: counterRiskProb,
          isDeadZoneTrade,
          rationale,
          risk,
        });
      }

      await new Promise((r) => setTimeout(r, 8));
      if (performance.now() - startedAt >= budgetMs) break;
    }

    const isRu = state.config?.language === 'ru';
    const allyHint = state.config?.assistAllies
      ? isRu
        ? `Координация союзников (${NATION_META[nation].side === 'allies' ? 'Allies' : 'Axis'}): синхронизируйте посадку авиации для прикрытия уязвимых столиц союзников.`
        : `Allied coordination (${NATION_META[nation].side === 'allies' ? 'Allies' : 'Axis'}): align fighter landings to reinforce vulnerable allied capitals.`
      : isRu
        ? 'Сосредоточьтесь на усилении ключевых точек собственной нации.'
        : 'Focus on reinforcing your own frontline and capital stack.';

    bestPlans = purchases
      .map((cand) => {
        const selected = evaluatedAttacks
          .slice()
          .sort((a, b) => b.expectedIpcSwing - a.expectedIpcSwing)
          .slice(0, 3);

        const attackScore = selected.reduce(
          (acc, a) => acc + a.expectedIpcSwing + a.winProb * 12 - (a.isDeadZoneTrade ? 3 : 0),
          0
        );
        const efficiency = (cand.cost / Math.max(1, treasury)) * 10;

        const rationale = [
          `Doctrine: ${cand.style} (${cand.cost}/${treasury} IPC, wave #${wave}).`,
          capitalInfo.threatened
            ? isRu
              ? 'Обнаружена угроза столице — алгоритм зарезервировал гарнизон пехоты.'
              : 'Capital threat detected — infantry garrison automatically reserved.'
            : isRu
              ? 'Столица в безопасности — разрешён активный наступательный манёвр.'
              : 'Capital secure — active offensive push enabled.',
        ];

        const risks: string[] = [];
        if (selected.some((a) => a.isDeadZoneTrade)) {
          risks.push(
            isRu
              ? 'Есть атака в «разменную зону» — используйте пехоту как щит и уводите авиацию в тыл.'
              : 'Includes a dead-zone trade — use infantry fodder and land air units safely behind the line.'
          );
        }
        if (treasury - cand.cost >= 3) {
          risks.push(isRu ? `Неиспользованный остаток: ${treasury - cand.cost} IPC.` : `Unspent treasury: ${treasury - cand.cost} IPC.`);
        }
        if (risks.length === 0) {
          risks.push(
            isRu
              ? 'Контролируйте линию снабжения и дальность посадки истребителей.'
              : 'Verify fighter landing range and enemy counter-attack reach.'
          );
        }

        return {
          score: attackScore + efficiency + cand.bonus,
          style: cand.style,
          recommendedPurchases: cand.purchases,
          purchaseCost: cand.cost,
          attacks: selected,
          nonCombatSummary: [
            isRu
              ? 'Посадите уцелевшую авиацию на защищённые сектора или авианосцы.'
              : 'Land surviving aircraft on fortified friendly territories or carriers.',
            allyHint,
          ],
          rationale,
          risks,
        };
      })
      .sort((a, b) => b.score - a.score);

    const elapsedMs = performance.now() - startedAt;
    onProgress({
      done: false,
      stoppedEarly: false,
      elapsedMs,
      budgetMs,
      progressPct: Math.min(99, (elapsedMs / budgetMs) * 100),
      simulationsCompleted: simsCompleted,
      bestPlans,
      engineUsed: 'local-ts',
    });

    if (rawTargets.length === 0) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  const finalProgress: AdviceProgress = {
    done: true,
    stoppedEarly: signal.stopped,
    elapsedMs: performance.now() - startedAt,
    budgetMs,
    progressPct: 100,
    simulationsCompleted: simsCompleted,
    bestPlans,
    engineUsed: 'local-ts',
  };
  onProgress(finalProgress);
  return finalProgress;
}
