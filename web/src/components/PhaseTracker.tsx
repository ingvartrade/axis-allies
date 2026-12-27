import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Crosshair,
  MoveRight,
  ShoppingCart,
  Sparkles,
  Swords,
} from 'lucide-react';
import { ALL_UNIT_TYPES, getUnitCatalog, NATION_META } from '../data/rulesets';
import {
  getActiveBattles,
  getRecommendedMobilizeZone,
  getSuggestedCombatMoves,
  getSuggestedNonCombatMoves,
  getSuggestedPurchase,
} from '../engine/phaseHelper';
import { GameState, NationId, Phase, UnitMap, UnitType } from '../types/game';
import { UnitIcon } from './UnitIcon';

interface Props {
  state: GameState;
  onSetPhase: (phase: Phase) => void;
  onNextPhase: () => void;
  onPurchase: (purchases: UnitMap) => void;
  onMoveUnits: (from: string, to: string, nation: NationId, units: UnitMap, kind: 'combat_move' | 'non_combat_move') => void;
  onApplyCombat: (zoneId: string, attacker: NationId, survAtk: UnitMap, survDef: UnitMap, won: boolean) => void;
  onMobilize: (zoneId: string) => void;
  onCollectIncome: (bonusIpc: number) => void;
  onOpenCombatCalc: (zoneId: string, attackers?: UnitMap, defenders?: UnitMap) => void;
}

export const PhaseTracker: React.FC<Props> = ({
  state,
  onNextPhase,
  onPurchase,
  onMoveUnits,
  onApplyCombat,
  onMobilize,
  onCollectIncome,
  onOpenCombatCalc,
}) => {
  const catalog = useMemo(() => getUnitCatalog(state.rulesetId), [state.rulesetId]);
  const nation = state.nations[state.activeNation];
  const zones = Object.values(state.zones);
  const myZonesWithUnits = zones.filter((z) =>
    Object.values(z.units[state.activeNation] ?? {}).some((c) => (c ?? 0) > 0)
  );

  // Smart phase proposals
  const suggestedPurchase = useMemo(() => getSuggestedPurchase(state), [state]);
  const suggestedAttacks = useMemo(
    () => (state.phase === 'combat_move' || state.phase === 'conduct_combat' ? getSuggestedCombatMoves(state) : []),
    [state]
  );
  const activeBattles = useMemo(
    () => (state.phase === 'conduct_combat' ? getActiveBattles(state) : []),
    [state]
  );
  const suggestedNonCombat = useMemo(
    () => (state.phase === 'non_combat_move' ? getSuggestedNonCombatMoves(state) : []),
    [state]
  );
  const recommendedFactory = useMemo(
    () => (state.phase === 'mobilize_new_units' ? getRecommendedMobilizeZone(state) : null),
    [state]
  );

  // Purchase draft
  const [buyDraft, setBuyDraft] = useState<UnitMap>({});
  const draftCost = Object.entries(buyDraft).reduce(
    (s, [ut, cnt]) => s + (catalog[ut as UnitType]?.cost ?? 0) * (cnt ?? 0),
    0
  );

  // Manual move draft
  const defaultFrom = myZonesWithUnits[0]?.id ?? zones[0]?.id ?? '';
  const [fromZone, setFromZone] = useState<string>(defaultFrom);
  const [toZone, setToZone] = useState<string>(zones[1]?.id ?? defaultFrom);
  const [moveDraft, setMoveDraft] = useState<UnitMap>({});

  // Combat resolution draft
  const [combatZone, setCombatZone] = useState<string>(activeBattles[0]?.zoneId ?? suggestedAttacks[0]?.toZoneId ?? defaultFrom);
  const [attackerWon, setAttackerWon] = useState(true);

  // Mobilize & Income
  const icZones = zones.filter((z) => z.hasIndustrialComplex && z.owner === state.activeNation);
  const [mobilizeZone, setMobilizeZone] = useState<string>(recommendedFactory?.zoneId ?? icZones[0]?.id ?? '');
  const [bonusIpc, setBonusIpc] = useState<number>(0);

  const ownedLand = zones.filter((z) => z.kind === 'land' && z.owner === state.activeNation);
  const territoryIncome = ownedLand.reduce((s, z) => s + z.ipc, 0);

  const safeFromZone = state.zones[fromZone] ? fromZone : defaultFrom;
  const availableInFrom = state.zones[safeFromZone]?.units[state.activeNation] ?? {};

  const adjustDraft = (
    setter: React.Dispatch<React.SetStateAction<UnitMap>>,
    ut: UnitType,
    delta: number,
    maxVal = 99
  ) => {
    setter((prev) => {
      const next = Math.max(0, Math.min(maxVal, (prev[ut] ?? 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[ut];
      else copy[ut] = next;
      return copy;
    });
  };

  const renderUnitPills = (units: UnitMap) => (
    <div className="chip-row" style={{ flexWrap: 'wrap' }}>
      {Object.entries(units)
        .filter(([, c]) => (c ?? 0) > 0)
        .map(([ut, cnt]) => (
          <span key={ut} className="badge mono">
            <UnitIcon type={ut as UnitType} size={14} /> {cnt}× {catalog[ut as UnitType]?.label ?? ut}
          </span>
        ))}
    </div>
  );

  return (
    <div className="col">
      {/* Phase 1: Purchase Units */}
      {state.phase === 'purchase_units' && (
        <div className="col">
          {/* Staff Recommendation for Balance */}
          <div className="card emphasized">
            <div className="card-header">
              <div>
                <span className="card-title text-good">
                  <Sparkles size={13} style={{ verticalAlign: -2 }} /> Рекомендация штаба на {nation.ipcTreasury} IPC
                </span>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 2 }}>{suggestedPurchase.style}</div>
              </div>
              <span className="badge good mono">{suggestedPurchase.cost} IPC</span>
            </div>
            <div style={{ marginBottom: 8 }}>{renderUnitPills(suggestedPurchase.units)}</div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>{suggestedPurchase.reason}</div>
            <button
              className="btn sm primary block"
              disabled={suggestedPurchase.cost === 0}
              onClick={() => setBuyDraft(suggestedPurchase.units)}
            >
              Заполнить корзину по рекомендации
            </button>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <ShoppingCart size={14} style={{ verticalAlign: -2 }} /> Закупка ({NATION_META[state.activeNation].name})
              </h3>
              <span className={`badge mono ${draftCost > nation.ipcTreasury ? 'danger' : 'good'}`}>
                {draftCost} / {nation.ipcTreasury} IPC
              </span>
            </div>

            <div className="col" style={{ gap: 6 }}>
              {ALL_UNIT_TYPES.map((ut) => {
                const st = catalog[ut];
                const cnt = buyDraft[ut] ?? 0;
                return (
                  <div className="unit-row" key={ut}>
                    <div className="row" style={{ minWidth: 0 }}>
                      <UnitIcon type={ut} size={22} color="var(--primary)" />
                      <div className="unit-label">
                        <span className="unit-name">{st.label}</span>
                        <span className="unit-sub">{st.cost} IPC · A:{st.attack} D:{st.defense} M:{st.movement}</span>
                      </div>
                    </div>
                    <div className="stepper">
                      <button className="step-btn" onClick={() => adjustDraft(setBuyDraft, ut, -1)}>−</button>
                      <span className="step-val">{cnt}</span>
                      <button className="step-btn" onClick={() => adjustDraft(setBuyDraft, ut, 1)}>+</button>
                      <button className="step-btn preset" onClick={() => adjustDraft(setBuyDraft, ut, 3)}>+3</button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              className="btn primary block"
              style={{ marginTop: 10 }}
              disabled={draftCost === 0 || draftCost > nation.ipcTreasury}
              onClick={() => {
                onPurchase(buyDraft);
                setBuyDraft({});
              }}
            >
              Зафиксировать закупку (−{draftCost} IPC)
            </button>
          </div>
        </div>
      )}

      {/* Phase 2: Combat Move (Proposals + Manual Move) */}
      {state.phase === 'combat_move' && (
        <div className="col">
          <div className="card emphasized">
            <div className="card-header">
              <h3 className="card-title text-danger">
                <Sparkles size={13} style={{ verticalAlign: -2 }} /> Предлагаемые атаки ({NATION_META[state.activeNation].short})
              </h3>
            </div>
            {suggestedAttacks.length === 0 ? (
              <div className="muted" style={{ fontSize: 13 }}>
                Выгодных смежных атак не найдено — выберите сектор на карте выше вручную или переходите к следующему шагу.
              </div>
            ) : (
              <div className="col" style={{ gap: 8 }}>
                {suggestedAttacks.map((atk, idx) => (
                  <div key={idx} className="stat-box">
                    <div className="row-between" style={{ marginBottom: 4 }}>
                      <strong style={{ fontSize: 13 }}>
                        {state.zones[atk.fromZoneId]?.name} → {state.zones[atk.toZoneId]?.name}
                      </strong>
                      <span className={`badge mono ${atk.winProb >= 0.72 ? 'good' : 'warn'}`}>
                        {Math.round(atk.winProb * 100)}%
                      </span>
                    </div>
                    <div style={{ marginBottom: 6 }}>{renderUnitPills(atk.units)}</div>
                    <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>{atk.reason}</div>
                    <div className="grid-2">
                      <button
                        className="btn sm danger"
                        onClick={() =>
                          onMoveUnits(atk.fromZoneId, atk.toZoneId, state.activeNation, atk.units, 'combat_move')
                        }
                      >
                        <MoveRight size={13} /> Применить атаку
                      </button>
                      <button
                        className="btn sm"
                        onClick={() => onOpenCombatCalc(atk.toZoneId, atk.units, atk.defenders)}
                      >
                        <Crosshair size={13} /> Настроить в бою
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Phase 3: Conduct Combat (Active Battles + Advisor Suggestions) */}
      {state.phase === 'conduct_combat' && (
        <div className="col">
          <div className="card emphasized">
            <div className="card-header">
              <h3 className="card-title text-danger">
                <Swords size={14} style={{ verticalAlign: -2 }} />{' '}
                {activeBattles.length > 0 ? `Активные бои (${activeBattles.length})` : 'Кого атаковать в этом ходу'}
              </h3>
            </div>

            {activeBattles.length > 0 ? (
              <div className="col" style={{ gap: 8 }}>
                {activeBattles.map((b) => (
                  <div key={b.zoneId} className="stat-box">
                    <div className="row-between" style={{ marginBottom: 4 }}>
                      <strong>{state.zones[b.zoneId]?.name}</strong>
                      <span className={`badge mono ${b.winProb >= 0.7 ? 'good' : 'warn'}`}>
                        {Math.round(b.winProb * 100)}% · {b.ipcSwing >= 0 ? '+' : ''}
                        {b.ipcSwing.toFixed(1)} IPC
                      </span>
                    </div>
                    <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>Атака:</div>
                    <div style={{ marginBottom: 6 }}>{renderUnitPills(b.attackers)}</div>
                    <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>Оборона:</div>
                    <div style={{ marginBottom: 8 }}>{renderUnitPills(b.defenders)}</div>
                    <div className="grid-2">
                      <button
                        className="btn sm"
                        onClick={() => onOpenCombatCalc(b.zoneId, b.attackers, b.defenders)}
                      >
                        <Crosshair size={13} /> Калькулятор
                      </button>
                      <button
                        className="btn sm primary"
                        onClick={() => onApplyCombat(b.zoneId, state.activeNation, b.attackers, {}, true)}
                      >
                        Засчитать захват
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : suggestedAttacks.length > 0 ? (
              <div className="col" style={{ gap: 8 }}>
                <div className="muted" style={{ fontSize: 12 }}>
                  Вы ещё не передвинули войска в фазе Combat Move. Вот кого штаб предлагает атаковать (можно сразу открыть и изменить состав):
                </div>
                {suggestedAttacks.map((atk, i) => (
                  <div key={i} className="stat-box">
                    <div className="row-between" style={{ marginBottom: 4 }}>
                      <strong style={{ fontSize: 13 }}>
                        {state.zones[atk.fromZoneId]?.name} → {state.zones[atk.toZoneId]?.name}
                      </strong>
                      <span className="badge good mono">{Math.round(atk.winProb * 100)}%</span>
                    </div>
                    <div style={{ marginBottom: 6 }}>{renderUnitPills(atk.units)}</div>
                    <button
                      className="btn sm primary block"
                      onClick={() => onOpenCombatCalc(atk.toZoneId, atk.units, atk.defenders)}
                    >
                      <Crosshair size={13} /> Открыть в расчёте боя (можно изменить)
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted" style={{ fontSize: 13 }}>Нет активных боёв. Можно переходить к Non-Combat Move.</div>
            )}
          </div>

          {/* Manual combat outcome recorder */}
          <div className="card">
            <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>
              Ручная фиксация итога боя
            </span>
            <select
              className="select"
              style={{ marginBottom: 8 }}
              value={combatZone}
              onChange={(e) => setCombatZone(e.target.value)}
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} ({z.ipc} IPC)
                </option>
              ))}
            </select>
            <div className="grid-2" style={{ marginBottom: 8 }}>
              <button className={`btn sm ${attackerWon ? 'primary' : ''}`} onClick={() => setAttackerWon(true)}>
                Захват ({NATION_META[state.activeNation].short})
              </button>
              <button className={`btn sm ${!attackerWon ? 'danger' : ''}`} onClick={() => setAttackerWon(false)}>
                Оборона устояла
              </button>
            </div>
            <button
              className="btn block"
              onClick={() => {
                const z = state.zones[combatZone];
                const currentAtk = z?.units[state.activeNation] ?? {};
                onApplyCombat(combatZone, state.activeNation, attackerWon ? currentAtk : {}, {}, attackerWon);
              }}
            >
              Записать исход боя
            </button>
          </div>
        </div>
      )}

      {/* Phase 4: Non-Combat Move */}
      {state.phase === 'non_combat_move' && (
        <div className="col">
          <div className="card emphasized">
            <div className="card-header">
              <h3 className="card-title text-good">
                <Sparkles size={13} style={{ verticalAlign: -2 }} /> Рекомендуемые переброски (Non-Combat)
              </h3>
            </div>
            {suggestedNonCombat.length === 0 ? (
              <div className="muted" style={{ fontSize: 13 }}>
                Свободных тыловых резервов не найдено — при необходимости перебросьте войска прямо на карте выше (тап Откуда → Куда).
              </div>
            ) : (
              <div className="col" style={{ gap: 8 }}>
                {suggestedNonCombat.map((m, idx) => (
                  <div key={idx} className="stat-box">
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>
                      {state.zones[m.fromZoneId]?.name} → {state.zones[m.toZoneId]?.name}
                    </div>
                    <div style={{ marginBottom: 6 }}>{renderUnitPills(m.units)}</div>
                    <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>{m.reason}</div>
                    <button
                      className="btn sm primary block"
                      onClick={() =>
                        onMoveUnits(m.fromZoneId, m.toZoneId, state.activeNation, m.units, 'non_combat_move')
                      }
                    >
                      <MoveRight size={13} /> Выполнить переброску
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Phase 5: Mobilize New Units */}
      {state.phase === 'mobilize_new_units' && (
        <div className="col">
          <div className="card emphasized">
            <div className="card-header">
              <h3 className="card-title text-good">
                <CheckCircle2 size={14} style={{ verticalAlign: -2 }} /> Мобилизация новых войск
              </h3>
              <span className="badge mono">Казна: {nation.ipcTreasury} IPC</span>
            </div>

            {Object.keys(nation.mobilizationQueue).length === 0 ? (
              <div className="col" style={{ gap: 8 }}>
                <div className="muted" style={{ fontSize: 13 }}>
                  Очередь мобилизации пуста. У вас на балансе <strong>{nation.ipcTreasury} IPC</strong> — штаб предлагает:
                </div>
                {suggestedPurchase.cost > 0 && (
                  <div className="stat-box">
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>
                      {suggestedPurchase.style} ({suggestedPurchase.cost} IPC)
                    </div>
                    <div style={{ marginBottom: 6 }}>{renderUnitPills(suggestedPurchase.units)}</div>
                    {recommendedFactory && (
                      <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>
                        Куда ставить: {recommendedFactory.reason}
                      </div>
                    )}
                    <button
                      className="btn sm primary block"
                      onClick={() => onPurchase(suggestedPurchase.units)}
                    >
                      Закупить на {suggestedPurchase.cost} IPC (в очередь мобилизации)
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="col" style={{ gap: 8 }}>
                <div>{renderUnitPills(nation.mobilizationQueue)}</div>
                {recommendedFactory && (
                  <div className="badge good" style={{ padding: 8, whiteSpace: 'normal' }}>
                    Рекомендация штаба: {recommendedFactory.reason}
                  </div>
                )}
                <label className="col" style={{ gap: 4 }}>
                  <span className="muted" style={{ fontSize: 12 }}>Завод (Industrial Complex)</span>
                  <select
                    className="select"
                    value={mobilizeZone || recommendedFactory?.zoneId || icZones[0]?.id || ''}
                    onChange={(e) => setMobilizeZone(e.target.value)}
                  >
                    {icZones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} (лимит {z.ipc} юн.)
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn primary block"
                  disabled={icZones.length === 0}
                  onClick={() => onMobilize(mobilizeZone || recommendedFactory?.zoneId || icZones[0]?.id || '')}
                >
                  Выставить войска на выбранный завод
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Phase 6: Collect Income */}
      {state.phase === 'collect_income' && (
        <div className="card emphasized">
          <div className="card-header">
            <h3 className="card-title text-good">
              <Coins size={14} style={{ verticalAlign: -2 }} /> Сбор дохода ({NATION_META[state.activeNation].name})
            </h3>
            <span className="badge mono">{ownedLand.length} терр.</span>
          </div>

          <div className="grid-2" style={{ marginBottom: 10 }}>
            <div className="stat-box">
              <div className="stat-val text-good">+{territoryIncome} IPC</div>
              <div className="stat-lbl">Доход ваших территорий</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{nation.ipcTreasury + territoryIncome + bonusIpc} IPC</div>
              <div className="stat-lbl">Баланс на след. раунд</div>
            </div>
          </div>

          <label className="col" style={{ gap: 4, marginBottom: 10 }}>
            <span className="muted" style={{ fontSize: 12 }}>Бонус National Objectives (если есть)</span>
            <input
              type="number"
              min={0}
              max={30}
              className="input"
              value={bonusIpc}
              onChange={(e) => setBonusIpc(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>

          <button
            className="btn primary block"
            onClick={() => {
              onCollectIncome(bonusIpc);
              setBonusIpc(0);
            }}
          >
            Собрать +{territoryIncome + bonusIpc} IPC и завершить ход <ArrowRight size={15} />
          </button>
        </div>
      )}

      {/* Manual Move Form fallback on Combat Move / Non-Combat Move */}
      {(state.phase === 'combat_move' || state.phase === 'non_combat_move') && (
        <div className="card">
          <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>
            Ручное перемещение (если удобнее списком)
          </span>
          <div className="grid-2" style={{ marginBottom: 8 }}>
            <select
              className="select"
              value={safeFromZone}
              onChange={(e) => {
                setFromZone(e.target.value);
                setMoveDraft({});
              }}
            >
              {myZonesWithUnits.map((z) => (
                <option key={z.id} value={z.id}>
                  Откуда: {z.name}
                </option>
              ))}
            </select>
            <select className="select" value={toZone} onChange={(e) => setToZone(e.target.value)}>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  Куда: {z.name}
                </option>
              ))}
            </select>
          </div>
          {Object.entries(availableInFrom).map(([ut, avail]) => {
            const st = catalog[ut as UnitType];
            const moving = moveDraft[ut as UnitType] ?? 0;
            return (
              <div className="unit-row" key={ut} style={{ marginBottom: 6 }}>
                <div className="row">
                  <UnitIcon type={ut as UnitType} size={18} />
                  <div className="unit-label">
                    <span className="unit-name" style={{ fontSize: 13 }}>{st.label}</span>
                    <span className="unit-sub">Есть: {avail}</span>
                  </div>
                </div>
                <div className="stepper">
                  <button className="step-btn" onClick={() => adjustDraft(setMoveDraft, ut as UnitType, -1, avail ?? 0)}>−</button>
                  <span className="step-val">{moving}</span>
                  <button className="step-btn" onClick={() => adjustDraft(setMoveDraft, ut as UnitType, 1, avail ?? 0)}>+</button>
                </div>
              </div>
            );
          })}
          <button
            className="btn block"
            disabled={Object.keys(moveDraft).length === 0 || safeFromZone === toZone}
            onClick={() => {
              onMoveUnits(
                safeFromZone,
                toZone,
                state.activeNation,
                moveDraft,
                state.phase === 'combat_move' ? 'combat_move' : 'non_combat_move'
              );
              setMoveDraft({});
            }}
          >
            Применить перемещение
          </button>
        </div>
      )}
    </div>
  );
};
