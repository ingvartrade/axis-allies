import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Crosshair,
  History,
  ListChecks,
  Lock,
  Map,
  Medal,
  SlidersHorizontal,
  Undo2,
  Unlock,
} from 'lucide-react';
import { CombatCalculator } from './components/CombatCalculator';
import { HistoryTab } from './components/HistoryTab';
import { PhaseTracker } from './components/PhaseTracker';
import { PhotoScanner } from './components/PhotoScanner';
import { RegionEditor } from './components/RegionEditor';
import { SetupScreen } from './components/SetupScreen';
import { StrategicAdvisor } from './components/StrategicAdvisor';
import { TacticalMap } from './components/TacticalMap';
import { NATION_META } from './data/rulesets';
import { checkEngineHealth, EngineHealth } from './engine/apiClient';
import { useGameStore } from './store/useGameStore';
import { Phase, PHASE_ORDER, RecommendedAttack, UnitMap } from './types/game';

type MainTab = 'map_phases' | 'combat' | 'advisor' | 'history';
type MapSubTab = 'board' | 'region' | 'phases' | 'photo';

const SHORT_PHASE_LABELS: Record<Phase, string> = {
  purchase_units: '1. Purchase',
  combat_move: '2. Combat Move',
  conduct_combat: '3. Combat',
  non_combat_move: '4. Non-Combat',
  mobilize_new_units: '5. Mobilize',
  collect_income: '6. Income',
};

export function App() {
  const store = useGameStore();
  const { state } = store;

  const [tab, setTab] = useState<MainTab>('map_phases');
  const [mapSub, setMapSub] = useState<MapSubTab>('board');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('russia');
  const [combatPreset, setCombatPreset] = useState<{ zoneId: string; attackers?: UnitMap; defenders?: UnitMap } | null>(null);
  const [advisorAttacks, setAdvisorAttacks] = useState<RecommendedAttack[]>([]);
  const [engine, setEngine] = useState<EngineHealth>({ available: false, engine: 'local-ts' });

  useEffect(() => {
    checkEngineHealth().then(setEngine);
  }, []);

  // Show intuitive Onboarding / Team Setup screen before game starts
  if (!state.config?.started) {
    return (
      <SetupScreen
        savedState={state}
        hasSavedProgress={store.hasSavedProgress}
        onStartNew={store.startNewGame}
        onResumeSaved={store.resumeGame}
      />
    );
  }

  const activeMeta = NATION_META[state.activeNation];
  const playerMeta = NATION_META[state.config.playerNation];
  const isMyTurn = state.activeNation === state.config.playerNation;
  const isAllyTurn = !isMyTurn && activeMeta.side === playerMeta.side;
  const isEnemyTurn = activeMeta.side !== playerMeta.side;
  const advisorAllowed = isMyTurn || (isAllyTurn && state.config.assistAllies);

  const activeTreasury = state.nations[state.activeNation]?.ipcTreasury ?? 0;
  const currentPhaseIdx = PHASE_ORDER.indexOf(state.phase);
  const guided = state.config.guidedStepMode;

  const openCombatForZone = (zoneId: string, attackers?: UnitMap, defenders?: UnitMap) => {
    setCombatPreset({ zoneId, attackers, defenders });
    setTab('combat');
  };

  const handlePhaseClick = (p: Phase, idx: number) => {
    // In Guided Step Mode, user cannot jump ahead to future phases
    if (guided && idx > currentPhaseIdx) return;
    store.setPhase(p);
    if (tab === 'map_phases') {
      if (p === 'combat_move' || p === 'non_combat_move') setMapSub('board');
      else setMapSub('phases');
    }
  };

  const handleStepForward = () => {
    const nextIdx = currentPhaseIdx + 1;
    store.nextPhase();
    if (nextIdx < PHASE_ORDER.length) {
      const nextP = PHASE_ORDER[nextIdx];
      if (nextP === 'combat_move' || nextP === 'non_combat_move') setMapSub('board');
      else setMapSub('phases');
    }
  };

  return (
    <div className="app-shell">
      {/* Shared Top Command Header */}
      <header className="top-bar">
        <div className="top-row">
          <div className="row" style={{ minWidth: 0 }}>
            <span className="nation-emblem" style={{ background: activeMeta.color }}>
              {activeMeta.short.slice(0, 3)}
            </span>
            <div className="top-title">
              <h1>
                {activeMeta.name} · Раунд {state.round}
              </h1>
              <div className="top-sub">
                {isMyTurn
                  ? 'Ваш ход'
                  : isAllyTurn
                    ? state.config.assistAllies
                      ? 'Ход союзника (подсказки вкл.)'
                      : 'Ход союзника'
                    : 'Ход противника'}{' '}
                · {engine.available ? `Rust (${engine.threads}T)` : 'Local JS'}
              </div>
            </div>
          </div>

          <div className="row" style={{ gap: 6, flexShrink: 0 }}>
            <div className="ipc-pill">
              <span className="ipc-pill-label">Баланс</span>
              <span className="ipc-pill-val">{activeTreasury} IPC</span>
            </div>
            <button
              className="icon-btn"
              disabled={!store.canUndo}
              onClick={store.undo}
              title="Отменить последнее действие"
            >
              <Undo2 size={16} />
              <span>Undo</span>
            </button>
          </div>
        </div>

        {/* Turn Phase Strip with Guided Step-by-Step Lock */}
        <div className="phase-strip" role="tablist" aria-label="Фазы хода">
          {PHASE_ORDER.map((p, idx) => {
            const locked = guided && idx > currentPhaseIdx;
            return (
              <button
                key={p}
                role="tab"
                aria-selected={state.phase === p}
                disabled={locked}
                className={`phase-pill ${state.phase === p ? 'active' : ''}`}
                style={{ opacity: locked ? 0.45 : 1 }}
                onClick={() => handlePhaseClick(p, idx)}
              >
                {locked && <Lock size={10} style={{ marginRight: 3, verticalAlign: -1 }} />}
                {SHORT_PHASE_LABELS[p]}
              </button>
            );
          })}
        </div>

        {/* Guided Step Action Bar */}
        <div className="row-between" style={{ paddingTop: 2 }}>
          <button
            className="btn sm"
            style={{ minHeight: 32, padding: '0 8px', fontSize: 11 }}
            onClick={() => store.updateConfig({ guidedStepMode: !guided })}
            title="Переключить строгий пошаговый режим"
          >
            {guided ? <Lock size={12} /> : <Unlock size={12} />}
            {guided ? 'По шагам' : 'Свободно'}
          </button>

          {isEnemyTurn ? (
            <div className="row" style={{ gap: 6 }}>
              <button
                className="btn sm"
                style={{ minHeight: 34 }}
                onClick={() => {
                  setTab('map_phases');
                  setMapSub('photo');
                }}
              >
                <Camera size={13} /> Фото-сверка
              </button>
              <button className="btn sm primary" style={{ minHeight: 34 }} onClick={store.finishOpponentTurn}>
                Завершить ход врага <ArrowRight size={13} />
              </button>
            </div>
          ) : (
            <button className="btn sm primary" style={{ minHeight: 34 }} onClick={handleStepForward}>
              {currentPhaseIdx < PHASE_ORDER.length - 1
                ? `Шаг ${currentPhaseIdx + 1}/6 · Далее`
                : 'Завершить ход нации'}{' '}
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      </header>

      <main className="main-content">
        {/* End-of-Round Photo Check Prompt */}
        {store.roundJustCompleted !== null && (
          <div className="card emphasized" style={{ background: 'var(--warning-container)' }}>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: 13 }}>
                Раунд {store.roundJustCompleted} завершён — сверить доску по фото?
              </strong>
            </div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
              Сделайте быстрый снимок спорного сектора или перейдите сразу к раунду {state.round}.
            </div>
            <div className="grid-2">
              <button
                className="btn sm primary"
                onClick={() => {
                  store.dismissRoundPhotoPrompt();
                  setTab('map_phases');
                  setMapSub('photo');
                }}
              >
                <Camera size={13} /> Сделать фото-сверку
              </button>
              <button className="btn sm" onClick={store.dismissRoundPhotoPrompt}>
                Пропустить → R{state.round}
              </button>
            </div>
          </div>
        )}

        {tab === 'map_phases' && (
          <>
            <div className="segmented cols-4" role="tablist" aria-label="Режим обзора карты">
              <button className={`seg-btn ${mapSub === 'board' ? 'active' : ''}`} onClick={() => setMapSub('board')}>
                <Map size={14} /> Карта
              </button>
              <button className={`seg-btn ${mapSub === 'region' ? 'active' : ''}`} onClick={() => setMapSub('region')}>
                <SlidersHorizontal size={14} /> Регион
              </button>
              <button className={`seg-btn ${mapSub === 'phases' ? 'active' : ''}`} onClick={() => setMapSub('phases')}>
                <ListChecks size={14} /> Фазы
              </button>
              <button className={`seg-btn ${mapSub === 'photo' ? 'active' : ''}`} onClick={() => setMapSub('photo')}>
                <Camera size={14} /> Фото
              </button>
            </div>

            {mapSub === 'board' && (
              <>
                <TacticalMap
                  state={state}
                  selectedZoneId={selectedZoneId}
                  advisorArrows={advisorAttacks}
                  onSelectZone={setSelectedZoneId}
                  onExecuteMove={store.moveUnits}
                  onOpenCombat={(zId) => openCombatForZone(zId)}
                />
                {(state.phase === 'combat_move' || state.phase === 'non_combat_move') && (
                  <PhaseTracker
                    state={state}
                    onSetPhase={store.setPhase}
                    onNextPhase={handleStepForward}
                    onPurchase={store.purchaseUnits}
                    onMoveUnits={store.moveUnits}
                    onApplyCombat={store.applyCombatResolution}
                    onMobilize={store.mobilizeQueuedUnits}
                    onCollectIncome={store.collectIncomeAndEndTurn}
                    onOpenCombatCalc={openCombatForZone}
                  />
                )}
              </>
            )}

            {mapSub === 'region' && (
              <RegionEditor
                state={state}
                onAdjustUnit={store.adjustZoneUnit}
                onSetOwner={store.setZoneOwner}
                onSendToCombat={openCombatForZone}
              />
            )}

            {mapSub === 'phases' && (
              <PhaseTracker
                state={state}
                onSetPhase={store.setPhase}
                onNextPhase={handleStepForward}
                onPurchase={store.purchaseUnits}
                onMoveUnits={store.moveUnits}
                onApplyCombat={store.applyCombatResolution}
                onMobilize={store.mobilizeQueuedUnits}
                onCollectIncome={store.collectIncomeAndEndTurn}
                onOpenCombatCalc={openCombatForZone}
              />
            )}

            {mapSub === 'photo' && (
              <PhotoScanner state={state} onApplyPhotoDelta={store.applyPhotoDelta} />
            )}
          </>
        )}

        {tab === 'combat' && (
          <CombatCalculator
            state={state}
            preferRust={engine.available}
            presetZoneId={combatPreset?.zoneId ?? null}
            presetAttackers={combatPreset?.attackers}
            presetDefenders={combatPreset?.defenders}
          />
        )}

        {tab === 'advisor' && (
          <>
            {!advisorAllowed && (
              <div className="badge warn" style={{ padding: 10, width: '100%' }}>
                Сейчас ход {activeMeta.name} (не ваша нация). Вы всё равно можете просчитать возможную угрозу противника.
              </div>
            )}
            <StrategicAdvisor
              state={state}
              preferRust={engine.available}
              onAdvisorAttacks={setAdvisorAttacks}
              onInspectCombat={openCombatForZone}
              onShowOnMap={() => {
                setTab('map_phases');
                setMapSub('board');
              }}
            />
          </>
        )}

        {tab === 'history' && (
          <HistoryTab
            state={state}
            onSwitchRuleset={store.switchRuleset}
            onImportJson={store.importStateJson}
            onRestoreKeyframe={store.restoreKeyframe}
            onOpenSetup={store.openSetup}
          />
        )}
      </main>

      {/* 4-Tab Bottom Navigation */}
      <nav className="bottom-nav" aria-label="Основная навигация">
        <div className="bottom-nav-inner">
          <button
            className={`nav-item ${tab === 'map_phases' ? 'active' : ''}`}
            onClick={() => setTab('map_phases')}
          >
            <Map size={20} />
            <span>Карта/Фазы</span>
          </button>
          <button className={`nav-item ${tab === 'combat' ? 'active' : ''}`} onClick={() => setTab('combat')}>
            <Crosshair size={20} />
            <span>Бой</span>
          </button>
          <button className={`nav-item ${tab === 'advisor' ? 'active' : ''}`} onClick={() => setTab('advisor')}>
            <Medal size={20} />
            <span>Советник</span>
          </button>
          <button className={`nav-item ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
            <History size={20} />
            <span>История</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
