import React, { useEffect, useMemo, useState } from 'react';
import { Crosshair, RotateCcw, Ship } from 'lucide-react';
import { getUnitCatalog, NATION_META } from '../data/rulesets';
import { simulateCombat } from '../engine/apiClient';
import { t, unitName } from '../i18n';
import { CombatResult, GameState, UnitMap, UnitType } from '../types/game';
import { UnitIcon } from './UnitIcon';

interface Props {
  state: GameState;
  preferRust: boolean;
  presetZoneId?: string | null;
  presetAttackers?: UnitMap;
  presetDefenders?: UnitMap;
}

const LAND_UNITS: UnitType[] = ['infantry', 'artillery', 'tank', 'fighter', 'bomber', 'aa_gun'];
const SEA_UNITS: UnitType[] = ['submarine', 'destroyer', 'cruiser', 'carrier', 'battleship', 'fighter', 'bomber', 'transport'];

export const CombatCalculator: React.FC<Props> = ({
  state,
  preferRust,
  presetZoneId,
  presetAttackers,
  presetDefenders,
}) => {
  const catalog = useMemo(() => getUnitCatalog(state.rulesetId), [state.rulesetId]);
  const lang = state.config?.language ?? 'en';
  const [sideTab, setSideTab] = useState<'atk' | 'def'>('atk');
  const [isSea, setIsSea] = useState(false);
  const [isAmphib, setIsAmphib] = useState(false);
  const [territoryIpc, setTerritoryIpc] = useState(3);
  const [trials, setTrials] = useState(5000);
  const [attackers, setAttackers] = useState<UnitMap>({ infantry: 4, artillery: 2, tank: 2, fighter: 1 });
  const [defenders, setDefenders] = useState<UnitMap>({ infantry: 3, artillery: 1, tank: 1, aa_gun: 1 });
  const [result, setResult] = useState<CombatResult | null>(null);
  const [running, setRunning] = useState(false);

  const visibleUnits = isSea ? SEA_UNITS : LAND_UNITS;
  const countUnits = (m: UnitMap) => Object.values(m).reduce((s, c) => s + (c ?? 0), 0);

  const updateCount = (side: 'atk' | 'def', ut: UnitType, delta: number) => {
    const setter = side === 'atk' ? setAttackers : setDefenders;
    setter((prev) => {
      const nextVal = Math.max(0, (prev[ut] ?? 0) + delta);
      const copy = { ...prev };
      if (nextVal === 0) delete copy[ut];
      else copy[ut] = nextVal;
      return copy;
    });
  };

  const loadFromZone = (zoneId: string) => {
    const z = state.zones[zoneId];
    if (!z) return;
    setIsSea(z.kind === 'sea');
    setTerritoryIpc(z.ipc);
    const activeSide = NATION_META[state.activeNation].side;
    const def: UnitMap = {};
    for (const [nId, uMap] of Object.entries(z.units)) {
      if (NATION_META[nId as keyof typeof NATION_META]?.side !== activeSide && uMap) {
        for (const [ut, cnt] of Object.entries(uMap)) {
          def[ut as UnitType] = (def[ut as UnitType] ?? 0) + (cnt ?? 0);
        }
      }
    }
    setDefenders(def);
  };

  useEffect(() => {
    if (presetZoneId) loadFromZone(presetZoneId);
    if (presetAttackers) setAttackers(presetAttackers);
    if (presetDefenders) setDefenders(presetDefenders);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetZoneId, presetAttackers, presetDefenders]);

  const runSim = async (customTrials = trials) => {
    setRunning(true);
    try {
      const res = await simulateCombat(
        {
          rulesetId: state.rulesetId,
          isSeaBattle: isSea,
          isAmphibious: isAmphib,
          territoryIpc,
          attackers,
          defenders,
          trials: customTrials,
        },
        preferRust
      );
      setResult(res);
    } finally {
      setRunning(false);
    }
  };

  // Auto-run a quick 1500-trial preview on initial mount & unit edits (like Stitch)
  useEffect(() => {
    let active = true;
    simulateCombat(
      {
        rulesetId: state.rulesetId,
        isSeaBattle: isSea,
        isAmphibious: isAmphib,
        territoryIpc,
        attackers,
        defenders,
        trials: 1500,
      },
      false
    ).then((res) => {
      if (active) setResult(res);
    });
    return () => {
      active = false;
    };
  }, [state.rulesetId, isSea, isAmphib, territoryIpc, attackers, defenders]);

  const probPct = result ? Math.round(result.attackerWinProb * 100) : 0;
  const riskLevel =
    probPct >= 75
      ? { label: t(lang, 'lowRisk'), cls: 'good' }
      : probPct >= 50
        ? { label: t(lang, 'medRisk'), cls: 'warn' }
        : { label: t(lang, 'highRisk'), cls: 'danger' };

  return (
    <div className="col">
      <article className="card emphasized">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div>
            <span className="card-title">{t(lang, 'captureProb')}</span>
            <div className="mono" style={{ fontSize: 30, fontWeight: 700, color: 'var(--primary)', lineHeight: 1.15 }}>
              {probPct}%
            </div>
          </div>
          <div className="col" style={{ alignItems: 'flex-end', gap: 4 }}>
            <span className={`badge ${riskLevel.cls}`}>{riskLevel.label}</span>
            <span className="muted mono" style={{ fontSize: 11 }}>
              {result?.engineUsed === 'rust-rayon' ? 'Rust Rayon' : 'Local JS'} · {result?.trials ?? 0}
            </span>
          </div>
        </div>

        <div className="grid-2 divider">
          <div>
            <span className="card-title" style={{ display: 'block', fontSize: 11 }}>{t(lang, 'expectedSwing')}</span>
            <span className={`mono ${result && result.expectedIpcSwing >= 0 ? 'text-good' : 'text-danger'}`} style={{ fontSize: 16, fontWeight: 700 }}>
              {result ? `${result.expectedIpcSwing >= 0 ? '+' : ''}${result.expectedIpcSwing.toFixed(1)} IPC` : '—'}
            </span>
          </div>
          <div>
            <span className="card-title" style={{ display: 'block', fontSize: 11 }}>{t(lang, 'attackerLosses')}</span>
            <span className="mono text-danger" style={{ fontSize: 16, fontWeight: 700 }}>
              {result
                ? `${result.attackerLossQuantiles.p50.toFixed(0)} / ${result.attackerLossQuantiles.p90.toFixed(0)} IPC`
                : '—'}
            </span>
          </div>
        </div>

        {result && (
          <div className="row-between muted mono" style={{ fontSize: 11, marginTop: 8 }}>
            <span>{t(lang, 'avgSurvivors')}: {result.avgAttackerSurvivors.toFixed(1)}</span>
            <span>{t(lang, 'avgRounds')}: {result.avgRounds.toFixed(1)}</span>
          </div>
        )}
      </article>

      <div className="chip-row">
        <button className={`chip ${!isSea ? 'active' : ''}`} onClick={() => setIsSea(false)}>
          <Crosshair size={13} /> {t(lang, 'land')}
        </button>
        <button className={`chip ${isSea ? 'active' : ''}`} onClick={() => setIsSea(true)}>
          <Ship size={13} /> {t(lang, 'sea')}
        </button>
        {!isSea && (
          <button className={`chip ${isAmphib ? 'active' : ''}`} onClick={() => setIsAmphib((v) => !v)}>
            {t(lang, 'amphibious')}
          </button>
        )}
        <select
          className="chip"
          value=""
          onChange={(e) => e.target.value && loadFromZone(e.target.value)}
          aria-label="Load defenders from map sector"
        >
          <option value="">{t(lang, 'fromSector')}</option>
          {Object.values(state.zones).map((z) => (
            <option key={z.id} value={z.id}>
              {z.name} ({z.ipc} IPC)
            </option>
          ))}
        </select>
        <button
          className="chip"
          onClick={() => {
            setAttackers({});
            setDefenders({});
          }}
        >
          <RotateCcw size={13} /> {t(lang, 'reset')}
        </button>
      </div>

      <div className="segmented cols-2" role="tablist">
        <button
          role="tab"
          aria-selected={sideTab === 'atk'}
          className={`seg-btn ${sideTab === 'atk' ? 'active' : ''}`}
          onClick={() => setSideTab('atk')}
        >
          {t(lang, 'attackers')} ({NATION_META[state.activeNation].short} · {countUnits(attackers)})
        </button>
        <button
          role="tab"
          aria-selected={sideTab === 'def'}
          className={`seg-btn ${sideTab === 'def' ? 'active' : ''}`}
          onClick={() => setSideTab('def')}
        >
          {t(lang, 'defenders')} ({countUnits(defenders)})
        </button>
      </div>

      <div className="col" style={{ gap: 6 }}>
        {visibleUnits
          .filter((u) => (sideTab === 'atk' ? u !== 'aa_gun' : true))
          .map((ut) => {
            const st = catalog[ut];
            const val = (sideTab === 'atk' ? attackers[ut] : defenders[ut]) ?? 0;
            return (
              <div className="unit-row" key={`${sideTab}-${ut}`}>
                <div className="row" style={{ minWidth: 0 }}>
                  <UnitIcon type={ut} size={22} color={sideTab === 'atk' ? 'var(--secondary)' : 'var(--primary)'} />
                  <div className="unit-label">
                    <span className="unit-name">{unitName(lang, ut)}</span>
                    <span className="unit-sub">
                      {sideTab === 'atk' ? `ATK ${st.attack}${ut === 'infantry' ? ' (2 w/ ART)' : ''}` : `DEF ${st.defense}`} · {st.cost} IPC
                    </span>
                  </div>
                </div>
                <div className="stepper">
                  <button className="step-btn" onClick={() => updateCount(sideTab, ut, -1)}>−</button>
                  <span className="step-val">{val}</span>
                  <button className="step-btn" onClick={() => updateCount(sideTab, ut, 1)}>+</button>
                  <button className="step-btn preset" onClick={() => updateCount(sideTab, ut, 5)}>+5</button>
                </div>
              </div>
            );
          })}
      </div>

      <button className="btn primary block" onClick={() => runSim(10000)} disabled={running}>
        {running ? t(lang, 'calculating') : t(lang, 'calcBattleBtn')}
      </button>
    </div>
  );
};
