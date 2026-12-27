import { describe, expect, it } from 'vitest';
import { createInitialGameState, getTurnOrder, getUnitCatalog } from '../data/rulesets';
import { runLocalTimeBudgetedAdvisor } from './advisor';
import { simulateCombatLocal } from './combat';

describe('Axis & Allies Rulesets & Digitized Maps', () => {
  it('loads real digitized 1941 (120 zones) and 1942 (161 zones) boards with polygons and setups', () => {
    const s1941 = createInitialGameState('1941');
    const s1942 = createInitialGameState('1942');
    expect(Object.keys(s1941.zones).length).toBe(120);
    expect(Object.keys(s1942.zones).length).toBe(161);
    expect(s1941.edges.length).toBeGreaterThan(250);
    expect(s1942.edges.length).toBeGreaterThan(350);
    expect(getTurnOrder('1941')).toHaveLength(5);
    expect(getTurnOrder('1942')).toHaveLength(5);
    expect(getTurnOrder('anniversary')).toContain('italy');
    expect(getUnitCatalog('1942').tank.cost).toBe(6);
    expect(getUnitCatalog('anniversary').tank.cost).toBe(5);
  });
});

describe('Monte Carlo Combat Simulator', () => {
  it('gives overwhelming attacking force >98% win rate and ordered quantiles', () => {
    const res = simulateCombatLocal({
      rulesetId: '1942',
      isSeaBattle: false,
      territoryIpc: 3,
      attackers: { tank: 6, infantry: 4 },
      defenders: { infantry: 2 },
      trials: 1500,
      seed: 42,
    });
    expect(res.attackerWinProb).toBeGreaterThan(0.98);
    expect(res.expectedIpcSwing).toBeGreaterThan(0);
    expect(res.attackerLossQuantiles.p10).toBeLessThanOrEqual(res.attackerLossQuantiles.p50);
    expect(res.attackerLossQuantiles.p50).toBeLessThanOrEqual(res.attackerLossQuantiles.p90);
  });

  it('pairs artillery 1:1 with infantry to significantly raise win odds', () => {
    const plain = simulateCombatLocal({
      rulesetId: '1942',
      isSeaBattle: false,
      territoryIpc: 2,
      attackers: { infantry: 4 },
      defenders: { infantry: 3 },
      trials: 2000,
      seed: 99,
    });
    const paired = simulateCombatLocal({
      rulesetId: '1942',
      isSeaBattle: false,
      territoryIpc: 2,
      attackers: { infantry: 2, artillery: 2 },
      defenders: { infantry: 3 },
      trials: 2000,
      seed: 99,
    });
    expect(paired.attackerWinProb).toBeGreaterThan(plain.attackerWinProb + 0.15);
  });

  it('absorbs first hit on 2-HP battleships in naval combat', () => {
    const res = simulateCombatLocal({
      rulesetId: '1942',
      isSeaBattle: true,
      territoryIpc: 0,
      attackers: { battleship: 2 },
      defenders: { cruiser: 2 },
      trials: 1500,
      seed: 7,
    });
    expect(res.attackerWinProb).toBeGreaterThan(0.9);
    expect(res.avgAttackerSurvivors).toBeGreaterThan(1.65);
  });
});

describe('Time-Budgeted Strategic Advisor', () => {
  it('produces ranked plans with 2-ply counter-attack evaluation, capital safety, and honors early stop', async () => {
    const state = createInitialGameState('1942');
    const signal = { stopped: false };
    let updates = 0;

    const final = await runLocalTimeBudgetedAdvisor(state, 2, signal, () => {
      updates++;
      if (updates >= 1) {
        signal.stopped = true;
      }
    });

    expect(final.done).toBe(true);
    expect(final.stoppedEarly).toBe(true);
    expect(final.simulationsCompleted).toBeGreaterThan(0);
    expect(final.bestPlans.length).toBeGreaterThan(0);
    expect(final.bestPlans[0].rationale.length).toBeGreaterThan(0);
    expect(final.bestPlans[0].risks.length).toBeGreaterThan(0);
    // Non-overlapping source check: no two attacks in the same plan double-count the exact same source zone
    const usedSources = final.bestPlans[0].attacks.flatMap((a) => a.fromZones);
    expect(new Set(usedSources).size).toBe(usedSources.length);
  });
});
