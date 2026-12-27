import { AdviceProgress, CombatRequest, CombatResult, GameState } from '../types/game';
import { runLocalTimeBudgetedAdvisor } from './advisor';
import { simulateCombatLocal } from './combat';

const RUST_API_BASE = 'http://localhost:8787';

export interface EngineHealth {
  available: boolean;
  engine: 'rust-rayon' | 'local-ts';
  threads?: number;
}

export async function checkEngineHealth(): Promise<EngineHealth> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 700);
    const res = await fetch(`${RUST_API_BASE}/api/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      return { available: true, engine: 'rust-rayon', threads: data.threads };
    }
  } catch {
    // Fallback silently to local in-browser engine
  }
  return { available: false, engine: 'local-ts' };
}

export async function simulateCombat(req: CombatRequest, preferRust = true): Promise<CombatResult> {
  if (preferRust) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${RUST_API_BASE}/api/combat/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          ruleset_id: req.rulesetId,
          is_sea_battle: req.isSeaBattle,
          is_amphibious: Boolean(req.isAmphibious),
          territory_ipc: req.territoryIpc,
          attackers: req.attackers,
          defenders: req.defenders,
          bombard_units: req.bombardUnits ?? {},
          trials: req.trials ?? 5000,
          seed: req.seed ?? null,
        }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const d = await res.json();
        return {
          trials: d.trials,
          attackerWinProb: d.attacker_win_prob,
          defenderWinProb: d.defender_win_prob,
          drawProb: d.draw_prob,
          avgAttackerSurvivors: d.avg_attacker_survivors,
          avgDefenderSurvivors: d.avg_defender_survivors,
          avgAttackerIpcLost: d.avg_attacker_ipc_lost,
          avgDefenderIpcLost: d.avg_defender_ipc_lost,
          expectedIpcSwing: d.expected_ipc_swing,
          attackerLossQuantiles: d.attacker_loss_quantiles,
          defenderLossQuantiles: d.defender_loss_quantiles,
          avgRounds: d.avg_rounds,
          engineUsed: 'rust-rayon',
        };
      }
    } catch {
      // Fall through to local TS simulator
    }
  }
  return simulateCombatLocal(req);
}

export async function runAdvisorSession(
  state: GameState,
  timeBudgetSec: number,
  preferRust: boolean,
  signal: { stopped: boolean; rustJobId?: string },
  onProgress: (p: AdviceProgress) => void
): Promise<AdviceProgress> {
  if (preferRust) {
    try {
      const startRes = await fetch(`${RUST_API_BASE}/api/advisor/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: {
            version: state.version,
            ruleset_id: state.rulesetId,
            round: state.round,
            active_nation: state.activeNation,
            phase: state.phase,
            nations: Object.fromEntries(
              Object.entries(state.nations).map(([k, v]) => [
                k,
                { id: v.id, side: v.side, ipc_treasury: v.ipcTreasury, mobilization_queue: v.mobilizationQueue },
              ])
            ),
            zones: Object.fromEntries(
              Object.entries(state.zones).map(([k, z]) => [
                k,
                {
                  id: z.id,
                  name: z.name,
                  kind: z.kind,
                  ipc: z.ipc,
                  owner: z.owner,
                  is_capital: Boolean(z.isCapital),
                  is_victory_city: Boolean(z.isVictoryCity),
                  has_industrial_complex: Boolean(z.hasIndustrialComplex),
                  units: z.units,
                },
              ])
            ),
            edges: state.edges,
          },
          time_budget_sec: timeBudgetSec,
        }),
      });

      if (startRes.ok) {
        const { job_id } = await startRes.json();
        signal.rustJobId = job_id;

        while (true) {
          if (signal.stopped) {
            await fetch(`${RUST_API_BASE}/api/advisor/stop/${job_id}`, { method: 'POST' });
          }
          const stRes = await fetch(`${RUST_API_BASE}/api/advisor/status/${job_id}`);
          if (!stRes.ok) break;
          const d = await stRes.json();
          const mapped: AdviceProgress = {
            done: d.done,
            stoppedEarly: d.stopped_early,
            elapsedMs: d.elapsed_ms,
            budgetMs: d.budget_ms,
            progressPct: d.progress_pct,
            simulationsCompleted: d.simulations_completed,
            bestPlans: (d.best_plans ?? []).map((p: Record<string, unknown>, idx: number) => ({
              score: Number(p.score ?? 0),
              style: `Plan #${idx + 1}`,
              recommendedPurchases: (p.recommended_purchases as Record<string, number>) ?? {},
              purchaseCost: Number(p.purchase_cost ?? 0),
              attacks: ((p.attacks as Array<Record<string, unknown>>) ?? []).map((a) => ({
                fromZones: (a.from_zones as string[]) ?? [],
                targetZone: String(a.target_zone ?? ''),
                attackers: (a.attackers as Record<string, number>) ?? {},
                winProb: Number(a.win_prob ?? 0),
                expectedIpcSwing: Number(a.expected_ipc_swing ?? 0),
                rationale: String(a.rationale ?? ''),
                risk: String(a.risk ?? ''),
              })),
              nonCombatSummary: (p.non_combat_summary as string[]) ?? [],
              rationale: (p.rationale as string[]) ?? [],
              risks: (p.risks as string[]) ?? [],
            })),
            engineUsed: 'rust-rayon',
          };
          onProgress(mapped);
          if (mapped.done || signal.stopped) return mapped;
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    } catch {
      // Fallback to local engine
    }
  }

  return runLocalTimeBudgetedAdvisor(state, timeBudgetSec, signal, onProgress);
}
