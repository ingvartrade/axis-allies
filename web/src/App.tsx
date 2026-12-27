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
import { Language, nationName, PHASE_SHORT, t } from './i18n';
import { useGameStore } from './store/useGameStore';
import { Phase, PHASE_ORDER, RecommendedAttack, UnitMap } from './types/game';

type MainTab = 'map_phases' | 'combat' | 'advisor' | 'history';
type MapSubTab = 'board' | 'region' | 'phases' | 'photo';

export function App() {
  const store = useGameStore();
  const { state } = store;
  const lang: Language = state.config?.language ?? 'en';

  const [tab, setTab] = useState<MainTab>('map_phases');
  const [mapSub, setMapSub] = useState<MapSubTab>('board');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('russia');
  const [combatPreset, setCombatPreset] = useState<{ zoneId: string; attackers?: UnitMap; defenders?: UnitMap } | null>(null);
  const [advisorAttacks, setAdvisorAttacks] = useState<RecommendedAttack[]>([]);
  const [engine, setEngine] = useState<EngineHealth>({ available: false, engine: 'local-ts' });

  useEffect(() => {
    checkEngineHealth().then(setEngine);
  }, []);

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
      <header className="top-bar">
        <div className="top-row">
          <div className="row" style={{ minWidth: 0 }}>
            <span className="nation-emblem" style={{ background: activeMeta.color }}>
              {activeMeta.short.slice(0, 3)}
            </span>
            <div className="top-title">
              <h1>
                {nationName(lang, state.activeNation)} · {t(lang, 'round')} {state.round}
              </h1>
              <div className="top-sub">
                {isMyTurn
                  ? t(lang, 'yourTurn')
                  : isAllyTurn
                    ? state.config.assistAllies
                      ? t(lang, 'allyTurnHint')
                      : t(lang, 'allyTurn')
                    : t(lang, 'enemyTurn')}{' '}
                · {engine.available ? `Rust (${engine.threads}T)` : 'Local JS'}
              </div>
            </div>
          </div>

          <div className="row" style={{ gap: 6, flexShrink: 0 }}>
            <button
              className="icon-btn"
              style={{ minWidth: 36, padding: '0 8px' }}
              onClick={() => store.updateConfig({ language: lang === 'en' ? 'ru' : 'en' })}
              title={t(lang, 'langTip')}
              aria-label={t(lang, 'langTip')}
            >
              {lang.toUpperCase()}
            </button>
            <div className="ipc-pill">
              <span className="ipc-pill-label">{t(lang, 'balance')}</span>
              <span className="ipc-pill-val">{activeTreasury} IPC</span>
            </div>
            <button
              className="icon-btn"
              disabled={!store.canUndo}
              onClick={store.undo}
              title={t(lang, 'undoTip')}
              aria-label={t(lang, 'undoTip')}
            >
              <Undo2 size={16} />
              <span>{t(lang, 'undo')}</span>
            </button>
          </div>
        </div>

        <div className="phase-strip" role="tablist" aria-label="Turn phases">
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
                title={locked ? 'Complete previous phase first (Guided Mode)' : PHASE_SHORT[p]}
              >
                {locked && <Lock size={10} style={{ marginRight: 3, verticalAlign: -1 }} />}
                {PHASE_SHORT[p]}
              </button>
            );
          })}
        </div>

        <div className="row-between" style={{ paddingTop: 2 }}>
          <button
            className="btn sm"
            style={{ minHeight: 32, padding: '0 8px', fontSize: 11 }}
            onClick={() => store.updateConfig({ guidedStepMode: !guided })}
            title={t(lang, 'guidedToggleTip')}
          >
            {guided ? <Lock size={12} /> : <Unlock size={12} />}
            {guided ? t(lang, 'guidedOn') : t(lang, 'guidedOff')}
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
                <Camera size={13} /> {t(lang, 'photoCheck')}
              </button>
              <button className="btn sm primary" style={{ minHeight: 34 }} onClick={store.finishOpponentTurn}>
                {t(lang, 'endEnemyTurn')} <ArrowRight size={13} />
              </button>
            </div>
          ) : (
            <button className="btn sm primary" style={{ minHeight: 34 }} onClick={handleStepForward}>
              {currentPhaseIdx < PHASE_ORDER.length - 1
                ? `${currentPhaseIdx + 1}/6 · ${t(lang, 'stepNext')}`
                : t(lang, 'endNationTurn')}{' '}
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      </header>

      <main className="main-content">
        {store.roundJustCompleted !== null && (
          <div className="card emphasized" style={{ background: 'var(--warning-container)' }}>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: 13 }}>
                {t(lang, 'round')} {store.roundJustCompleted} {t(lang, 'roundCompletePrompt')}
              </strong>
            </div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
              {t(lang, 'roundCompleteSub')} {state.round}.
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
                <Camera size={13} /> {t(lang, 'takePhoto')}
              </button>
              <button className="btn sm" onClick={store.dismissRoundPhotoPrompt}>
                {t(lang, 'skipToRound')}{state.round}
              </button>
            </div>
          </div>
        )}

        {tab === 'map_phases' && (
          <>
            <div className="segmented cols-4" role="tablist" aria-label="Map view mode">
              <button className={`seg-btn ${mapSub === 'board' ? 'active' : ''}`} onClick={() => setMapSub('board')}>
                <Map size={14} /> {t(lang, 'subBoard')}
              </button>
              <button className={`seg-btn ${mapSub === 'region' ? 'active' : ''}`} onClick={() => setMapSub('region')}>
                <SlidersHorizontal size={14} /> {t(lang, 'subRegion')}
              </button>
              <button className={`seg-btn ${mapSub === 'phases' ? 'active' : ''}`} onClick={() => setMapSub('phases')}>
                <ListChecks size={14} /> {t(lang, 'subPhases')}
              </button>
              <button className={`seg-btn ${mapSub === 'photo' ? 'active' : ''}`} onClick={() => setMapSub('photo')}>
                <Camera size={14} /> {t(lang, 'subPhoto')}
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
                {lang === 'ru'
                  ? `Сейчас ход ${nationName(lang, state.activeNation)}. Вы всё равно можете просчитать угрозу противника.`
                  : `Currently ${nationName(lang, state.activeNation)}'s turn. You can still simulate their likely moves.`}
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
            onChangeLanguage={(language) => store.updateConfig({ language })}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Main navigation">
        <div className="bottom-nav-inner">
          <button className={`nav-item ${tab === 'map_phases' ? 'active' : ''}`} onClick={() => setTab('map_phases')}>
            <Map size={20} />
            <span>{t(lang, 'tabMapPhases')}</span>
          </button>
          <button className={`nav-item ${tab === 'combat' ? 'active' : ''}`} onClick={() => setTab('combat')}>
            <Crosshair size={20} />
            <span>{t(lang, 'tabCombat')}</span>
          </button>
          <button className={`nav-item ${tab === 'advisor' ? 'active' : ''}`} onClick={() => setTab('advisor')}>
            <Medal size={20} />
            <span>{t(lang, 'tabAdvisor')}</span>
          </button>
          <button className={`nav-item ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
            <History size={20} />
            <span>{t(lang, 'tabHistory')}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
