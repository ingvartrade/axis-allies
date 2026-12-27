import React, { useRef, useState } from 'react';
import { AlertTriangle, Crosshair, Map, Play, Square } from 'lucide-react';
import { getUnitCatalog, NATION_META } from '../data/rulesets';
import { runAdvisorSession } from '../engine/apiClient';
import { AdviceProgress, GameState, RecommendedAttack, UnitType } from '../types/game';

interface Props {
  state: GameState;
  preferRust: boolean;
  onAdvisorAttacks: (attacks: RecommendedAttack[]) => void;
  onInspectCombat: (zoneId: string) => void;
  onShowOnMap: () => void;
}

const BUDGET_PRESETS = [
  { label: 'Быстро', sec: 4 },
  { label: '1 мин', sec: 60 },
  { label: '3 мин', sec: 180 },
  { label: '5 мин', sec: 300 },
];

export const StrategicAdvisor: React.FC<Props> = ({
  state,
  preferRust,
  onAdvisorAttacks,
  onInspectCombat,
  onShowOnMap,
}) => {
  const [budgetSec, setBudgetSec] = useState<number>(4);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<AdviceProgress | null>(null);
  const stopSignalRef = useRef<{ stopped: boolean; rustJobId?: string }>({ stopped: false });

  const catalog = getUnitCatalog(state.rulesetId);

  const startSearch = async () => {
    stopSignalRef.current = { stopped: false };
    setRunning(true);
    try {
      const res = await runAdvisorSession(state, budgetSec, preferRust, stopSignalRef.current, (p) => {
        setProgress(p);
        if (p.bestPlans[0]?.attacks) {
          onAdvisorAttacks(p.bestPlans[0].attacks);
        }
      });
      if (res.bestPlans[0]?.attacks) {
        onAdvisorAttacks(res.bestPlans[0].attacks);
      }
    } finally {
      setRunning(false);
    }
  };

  const stopEarly = () => {
    stopSignalRef.current.stopped = true;
  };

  const topPlan = progress?.bestPlans[0];

  return (
    <div className="col">
      {/* Duration Toggle & Status (Stitch Cartographic Staff) */}
      <div className="col" style={{ gap: 8 }}>
        <div className="row-between">
          <span className="card-title">Глубина расчёта ({NATION_META[state.activeNation].short})</span>
          <span className="muted mono" style={{ fontSize: 12 }}>
            {preferRust ? 'Rust Rayon' : 'Local JS'} · {budgetSec}с
          </span>
        </div>

        <div className="segmented cols-4" role="radiogroup" aria-label="Длительность расчёта">
          {BUDGET_PRESETS.map((p) => (
            <button
              key={p.sec}
              role="radio"
              aria-checked={budgetSec === p.sec}
              disabled={running}
              className={`seg-btn ${budgetSec === p.sec ? 'active' : ''}`}
              onClick={() => setBudgetSec(p.sec)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {!running ? (
          <button className="btn primary block" onClick={startSearch}>
            <Play size={15} /> Запустить расчёт плана ({budgetSec}с)
          </button>
        ) : (
          <button className="btn danger block" onClick={stopEarly}>
            <Square size={15} /> Остановить досрочно и вернуть лучший план
          </button>
        )}

        {/* Execution Status Bar */}
        {progress && (
          <div className="card subtle" style={{ padding: '10px 12px' }}>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <div className="row" style={{ gap: 6 }}>
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 99,
                    background: progress.done ? 'var(--primary)' : 'var(--warning)',
                    display: 'inline-block',
                  }}
                />
                <span style={{ fontSize: 12, fontWeight: 700 }}>
                  {progress.done
                    ? progress.stoppedEarly
                      ? 'Остановлено досрочно · лучший план'
                      : 'Готово'
                    : 'Идёт поиск вариантов...'}
                </span>
              </div>
              <span className="mono muted" style={{ fontSize: 12 }}>
                {progress.simulationsCompleted.toLocaleString()} прогонов
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress.progressPct}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* Staff Recommendation Cards */}
      {topPlan && (
        <div className="col">
          <div className="row-between">
            <span className="card-title">Рекомендации на ход ({topPlan.style})</span>
            <button className="btn sm" onClick={onShowOnMap}>
              <Map size={13} /> Стрелки на карте
            </button>
          </div>

          {/* Card 1: Purchase */}
          <article className="card">
            <div className="card-header">
              <div>
                <span className="card-title text-good">Purchase · Закупка</span>
                <h3 style={{ margin: '2px 0 0', fontSize: 16 }}>
                  {Object.entries(topPlan.recommendedPurchases)
                    .map(([ut, cnt]) => `${cnt} ${catalog[ut as UnitType]?.label ?? ut}`)
                    .join(' · ') || 'Копить IPC'}
                </h3>
              </div>
              <span className="mono" style={{ fontWeight: 700 }}>{topPlan.purchaseCost} IPC</span>
            </div>
            <p className="muted" style={{ margin: '0 0 8px', fontSize: 13 }}>{topPlan.rationale.join(' ')}</p>
            <div className="row-between divider">
              <span className="mono" style={{ fontSize: 12 }}>Score: {topPlan.score.toFixed(1)}</span>
              <span className="badge good">Надёжно</span>
            </div>
          </article>

          {/* Card 2+: Recommended Attacks */}
          {topPlan.attacks.map((atk, idx) => {
            const pct = Math.round(atk.winProb * 100);
            const riskCls = pct >= 75 ? 'good' : pct >= 55 ? 'warn' : 'danger';
            const fromName = state.zones[atk.fromZones[0]]?.name ?? atk.fromZones[0];
            const toName = state.zones[atk.targetZone]?.name ?? atk.targetZone;
            return (
              <article className="card emphasized" key={idx}>
                <div className="card-header">
                  <div>
                    <span className="card-title text-danger">Combat Move · Атака</span>
                    <h3 style={{ margin: '2px 0 0', fontSize: 16 }}>
                      {fromName} → {toName}
                    </h3>
                  </div>
                  <span className={`mono ${pct >= 75 ? 'text-good' : 'text-warn'}`} style={{ fontSize: 16, fontWeight: 700 }}>
                    {pct}%
                  </span>
                </div>
                <p style={{ margin: '0 0 6px', fontSize: 13 }}>{atk.rationale}</p>
                <p className="text-warn" style={{ margin: '0 0 10px', fontSize: 12 }}>
                  <AlertTriangle size={12} style={{ verticalAlign: -1 }} /> {atk.risk}
                </p>
                <div className="row-between divider">
                  <span className={`badge ${riskCls}`}>
                    {pct >= 75 ? 'Низкий риск' : pct >= 55 ? 'Средний риск' : 'Высокий риск'}
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn sm" onClick={onShowOnMap}>
                      <Map size={13} /> На карте
                    </button>
                    <button className="btn sm" onClick={() => onInspectCombat(atk.targetZone)}>
                      <Crosshair size={13} /> В бой
                    </button>
                  </div>
                </div>
              </article>
            );
          })}

          {/* Non-Combat & Risks */}
          <article className="card">
            <span className="card-title text-good">Non-Combat · Переброска и риски</span>
            <ul style={{ margin: '6px 0 8px', paddingLeft: 18, fontSize: 13 }}>
              {topPlan.nonCombatSummary.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
            <div className="divider">
              {topPlan.risks.map((r, i) => (
                <div key={i} className="text-warn" style={{ fontSize: 12 }}>
                  • {r}
                </div>
              ))}
            </div>
          </article>
        </div>
      )}
    </div>
  );
};
