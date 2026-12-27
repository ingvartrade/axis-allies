import { useCallback, useEffect, useState } from 'react';
import { createInitialGameState, getTurnOrder, getUnitCatalog, NATION_META } from '../data/rulesets';
import {
  DeltaEntry,
  GameConfig,
  GameState,
  NationId,
  Phase,
  PHASE_ORDER,
  RecordingKeyframe,
  RulesetId,
  UnitMap,
  UnitType,
} from '../types/game';

const STORAGE_KEY = 'aa_tactical_advisor_state_v3';
const MAX_UNDO = 40;
const MAX_RECORDING = 80;

function makeKeyframe(state: GameState, label: string): RecordingKeyframe {
  const { history: _h, recording: _r, ...snapshot } = state;
  return {
    id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    round: state.round,
    nation: state.activeNation,
    phase: state.phase,
    label,
    snapshot: JSON.parse(JSON.stringify(snapshot)),
  };
}

function loadSavedState(): GameState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as GameState;
      if (parsed && parsed.version === '1.0.0' && parsed.zones && parsed.nations) {
        return {
          ...parsed,
          config: {
            started: false,
            language: 'en',
            playerNation: 'ussr',
            assistAllies: true,
            guidedStepMode: true,
            autoPhotoPrompt: true,
            ...(parsed.config as Partial<GameConfig> | undefined),
          },
          recording: parsed.recording ?? [],
        };
      }
    }
  } catch {
    // Ignore corrupt localStorage
  }
  return createInitialGameState('1942');
}

function makeDelta(
  state: GameState,
  kind: DeltaEntry['kind'],
  summary: string,
  payload: Record<string, unknown>
): DeltaEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    round: state.round,
    nation: state.activeNation,
    phase: state.phase,
    kind,
    summary,
    payload,
  };
}

export function useGameStore() {
  const [state, setState] = useState<GameState>(loadSavedState);
  const [undoStack, setUndoStack] = useState<GameState[]>([]);
  const [roundJustCompleted, setRoundJustCompleted] = useState<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  const commit = useCallback((updater: (prev: GameState) => GameState, recordLabel?: string) => {
    setState((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      setUndoStack((stack) => [...stack.slice(-(MAX_UNDO - 1)), prev]);
      if (recordLabel) {
        const kf = makeKeyframe(next, recordLabel);
        return {
          ...next,
          recording: [...next.recording, kf].slice(-MAX_RECORDING),
        };
      }
      return next;
    });
  }, []);

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setState(previous);
      return stack.slice(0, -1);
    });
  }, []);

  const startNewGame = useCallback(
    (opts: {
      rulesetId: RulesetId;
      language: 'en' | 'ru';
      playerNation: NationId;
      assistAllies: boolean;
      guidedStepMode: boolean;
      autoPhotoPrompt: boolean;
    }) => {
      const fresh = createInitialGameState(opts.rulesetId);
      fresh.config = {
        started: true,
        language: opts.language,
        playerNation: opts.playerNation,
        assistAllies: opts.assistAllies,
        guidedStepMode: opts.guidedStepMode,
        autoPhotoPrompt: opts.autoPhotoPrompt,
      };
      fresh.recording = [makeKeyframe(fresh, `Match start (${opts.rulesetId})`)];
      setUndoStack([]);
      setRoundJustCompleted(null);
      setState(fresh);
    },
    []
  );

  const resumeGame = useCallback(() => {
    setState((prev) => ({ ...prev, config: { ...prev.config, started: true } }));
  }, []);

  const openSetup = useCallback(() => {
    setState((prev) => ({ ...prev, config: { ...prev.config, started: false } }));
  }, []);

  const updateConfig = useCallback((partial: Partial<GameConfig>) => {
    setState((prev) => ({ ...prev, config: { ...prev.config, ...partial } }));
  }, []);

  const restoreKeyframe = useCallback(
    (keyframeId: string) => {
      commit((prev) => {
        const kf = prev.recording.find((k) => k.id === keyframeId);
        if (!kf) return prev;
        return {
          ...prev,
          ...JSON.parse(JSON.stringify(kf.snapshot)),
          config: { ...kf.snapshot.config, started: true },
        };
      });
    },
    [commit]
  );

  const setPhase = useCallback(
    (phase: Phase) => {
      commit((prev) => ({ ...prev, phase }));
    },
    [commit]
  );

  const nextPhase = useCallback(() => {
    commit((prev) => {
      const idx = PHASE_ORDER.indexOf(prev.phase);
      if (idx < PHASE_ORDER.length - 1) {
        return { ...prev, phase: PHASE_ORDER[idx + 1] };
      }
      const order = getTurnOrder(prev.rulesetId);
      const nIdx = order.indexOf(prev.activeNation);
      const nextNation = order[(nIdx + 1) % order.length];
      const wrappedRound = nIdx + 1 >= order.length;
      if (wrappedRound && prev.config.autoPhotoPrompt) {
        setRoundJustCompleted(prev.round);
      }
      return {
        ...prev,
        round: wrappedRound ? prev.round + 1 : prev.round,
        activeNation: nextNation,
        phase: 'purchase_units',
      };
    }, 'Переход фазы/хода');
  }, [commit]);

  const finishOpponentTurn = useCallback(() => {
    commit((prev) => {
      const order = getTurnOrder(prev.rulesetId);
      const nIdx = order.indexOf(prev.activeNation);
      const nextNation = order[(nIdx + 1) % order.length];
      const wrappedRound = nIdx + 1 >= order.length;
      if (wrappedRound && prev.config.autoPhotoPrompt) {
        setRoundJustCompleted(prev.round);
      }
      const entry = makeDelta(
        prev,
        'income',
        `Ход противника ${NATION_META[prev.activeNation].short} завершён → ${NATION_META[nextNation].short}`,
        { skippedOpponent: prev.activeNation }
      );
      return {
        ...prev,
        round: wrappedRound ? prev.round + 1 : prev.round,
        activeNation: nextNation,
        phase: 'purchase_units',
        history: [entry, ...prev.history].slice(0, 120),
      };
    }, 'Завершён ход противника');
  }, [commit]);

  const setActiveNation = useCallback(
    (nation: NationId) => {
      commit((prev) => ({ ...prev, activeNation: nation }));
    },
    [commit]
  );

  const switchRuleset = useCallback(
    (rulesetId: RulesetId) => {
      commit((prev) => {
        const fresh = createInitialGameState(rulesetId);
        fresh.config = { ...prev.config, started: true };
        return fresh;
      }, `Смена правил → ${rulesetId}`);
    },
    [commit]
  );

  const adjustZoneUnit = useCallback(
    (zoneId: string, nation: NationId, unitType: UnitType, delta: number) => {
      commit((prev) => {
        const zone = prev.zones[zoneId];
        if (!zone) return prev;
        const currMap = zone.units[nation] ?? {};
        const currVal = currMap[unitType] ?? 0;
        const nextVal = Math.max(0, currVal + delta);
        if (nextVal === currVal) return prev;

        const nextNationMap: UnitMap = { ...currMap };
        if (nextVal === 0) delete nextNationMap[unitType];
        else nextNationMap[unitType] = nextVal;

        const entry = makeDelta(
          prev,
          'zone_edit',
          `${zone.name}: ${NATION_META[nation].short} ${unitType} ${delta > 0 ? '+' : ''}${delta} (→ ${nextVal})`,
          { zoneId, nation, unitType, delta, nextVal }
        );

        return {
          ...prev,
          zones: { ...prev.zones, [zoneId]: { ...zone, units: { ...zone.units, [nation]: nextNationMap } } },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, `Правка ${zoneId}`);
    },
    [commit]
  );

  const setZoneOwner = useCallback(
    (zoneId: string, owner: NationId | null) => {
      commit((prev) => {
        const zone = prev.zones[zoneId];
        if (!zone || zone.kind === 'sea' || zone.owner === owner) return prev;
        const entry = makeDelta(
          prev,
          'zone_edit',
          `${zone.name}: владелец → ${owner ? NATION_META[owner].short : 'Neutral'}`,
          { zoneId, owner }
        );
        return {
          ...prev,
          zones: { ...prev.zones, [zoneId]: { ...zone, owner } },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, `Владелец ${zoneId}`);
    },
    [commit]
  );

  const purchaseUnits = useCallback(
    (purchases: UnitMap) => {
      commit((prev) => {
        const catalog = getUnitCatalog(prev.rulesetId);
        const nation = prev.nations[prev.activeNation];
        let cost = 0;
        const parts: string[] = [];
        for (const [ut, cnt] of Object.entries(purchases)) {
          if ((cnt ?? 0) > 0) {
            cost += catalog[ut as UnitType].cost * (cnt ?? 0);
            parts.push(`${cnt}×${catalog[ut as UnitType].short}`);
          }
        }
        if (cost === 0 || cost > nation.ipcTreasury) return prev;

        const nextQueue: UnitMap = { ...nation.mobilizationQueue };
        for (const [ut, cnt] of Object.entries(purchases)) {
          if ((cnt ?? 0) > 0) {
            nextQueue[ut as UnitType] = (nextQueue[ut as UnitType] ?? 0) + (cnt ?? 0);
          }
        }

        const entry = makeDelta(
          prev,
          'purchase',
          `${NATION_META[prev.activeNation].short} закупил: ${parts.join(', ')} (-${cost} IPC)`,
          { purchases, cost }
        );

        return {
          ...prev,
          nations: {
            ...prev.nations,
            [prev.activeNation]: {
              ...nation,
              ipcTreasury: nation.ipcTreasury - cost,
              mobilizationQueue: nextQueue,
            },
          },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, 'Закупка войск');
    },
    [commit]
  );

  const moveUnits = useCallback(
    (fromZoneId: string, toZoneId: string, nation: NationId, unitsToMove: UnitMap, phaseKind: 'combat_move' | 'non_combat_move') => {
      commit((prev) => {
        const fromZ = prev.zones[fromZoneId];
        const toZ = prev.zones[toZoneId];
        if (!fromZ || !toZ || fromZoneId === toZoneId) return prev;

        const fromUnits: UnitMap = { ...(fromZ.units[nation] ?? {}) };
        const toUnits: UnitMap = { ...(toZ.units[nation] ?? {}) };
        const movedDesc: string[] = [];

        for (const [ut, reqCnt] of Object.entries(unitsToMove)) {
          const avail = fromUnits[ut as UnitType] ?? 0;
          const actual = Math.min(avail, reqCnt ?? 0);
          if (actual <= 0) continue;
          const rem = avail - actual;
          if (rem === 0) delete fromUnits[ut as UnitType];
          else fromUnits[ut as UnitType] = rem;
          toUnits[ut as UnitType] = (toUnits[ut as UnitType] ?? 0) + actual;
          movedDesc.push(`${actual}×${ut}`);
        }
        if (movedDesc.length === 0) return prev;

        const entry = makeDelta(
          prev,
          'move',
          `${phaseKind === 'combat_move' ? 'Атака' : 'Переброска'}: ${fromZ.name} → ${toZ.name} (${movedDesc.join(', ')})`,
          { fromZoneId, toZoneId, nation, unitsToMove }
        );

        return {
          ...prev,
          zones: {
            ...prev.zones,
            [fromZoneId]: { ...fromZ, units: { ...fromZ.units, [nation]: fromUnits } },
            [toZoneId]: { ...toZ, units: { ...toZ.units, [nation]: toUnits } },
          },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, `${phaseKind === 'combat_move' ? 'Атака' : 'Ход'} ${fromZoneId}→${toZoneId}`);
    },
    [commit]
  );

  const applyCombatResolution = useCallback(
    (zoneId: string, attackerNation: NationId, survivingAttackers: UnitMap, survivingDefenders: UnitMap, attackerWon: boolean) => {
      commit((prev) => {
        const zone = prev.zones[zoneId];
        if (!zone) return prev;
        const atkSide = NATION_META[attackerNation].side;
        const nextUnits: Partial<Record<NationId, UnitMap>> = {};

        for (const [nId, uMap] of Object.entries(zone.units)) {
          const side = NATION_META[nId as NationId]?.side;
          if (side === atkSide) {
            if (nId === attackerNation) nextUnits[attackerNation] = survivingAttackers;
            else nextUnits[nId as NationId] = uMap;
          } else if (!attackerWon) {
            nextUnits[nId as NationId] = survivingDefenders;
          }
        }
        if (!nextUnits[attackerNation]) nextUnits[attackerNation] = survivingAttackers;

        const nextOwner = attackerWon && zone.kind === 'land' ? attackerNation : zone.owner;
        const entry = makeDelta(
          prev,
          'combat_result',
          `Бой в ${zone.name}: ${attackerWon ? `захват (${NATION_META[attackerNation].short})` : 'оборона устояла'}`,
          { zoneId, attackerNation, attackerWon }
        );

        return {
          ...prev,
          zones: { ...prev.zones, [zoneId]: { ...zone, owner: nextOwner, units: nextUnits } },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, `Бой в ${zoneId}`);
    },
    [commit]
  );

  const mobilizeQueuedUnits = useCallback(
    (zoneId: string) => {
      commit((prev) => {
        const zone = prev.zones[zoneId];
        const nation = prev.nations[prev.activeNation];
        if (!zone || !zone.hasIndustrialComplex) return prev;
        const queue = nation.mobilizationQueue;
        const entries = Object.entries(queue).filter(([, c]) => (c ?? 0) > 0);
        if (entries.length === 0) return prev;

        const targetMap: UnitMap = { ...(zone.units[prev.activeNation] ?? {}) };
        const placed: string[] = [];
        for (const [ut, cnt] of entries) {
          targetMap[ut as UnitType] = (targetMap[ut as UnitType] ?? 0) + (cnt ?? 0);
          placed.push(`${cnt}×${ut}`);
        }

        const entry = makeDelta(prev, 'mobilize', `Мобилизация в ${zone.name}: ${placed.join(', ')}`, { zoneId, placed: queue });

        return {
          ...prev,
          nations: { ...prev.nations, [prev.activeNation]: { ...nation, mobilizationQueue: {} } },
          zones: { ...prev.zones, [zoneId]: { ...zone, units: { ...zone.units, [prev.activeNation]: targetMap } } },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, `Мобилизация в ${zoneId}`);
    },
    [commit]
  );

  const collectIncomeAndEndTurn = useCallback(
    (bonusIpc = 0) => {
      commit((prev) => {
        const active = prev.activeNation;
        const territoryIncome = Object.values(prev.zones)
          .filter((z) => z.kind === 'land' && z.owner === active)
          .reduce((sum, z) => sum + z.ipc, 0);
        const total = territoryIncome + Math.max(0, bonusIpc);

        const order = getTurnOrder(prev.rulesetId);
        const idx = order.indexOf(active);
        const nextNation = order[(idx + 1) % order.length];
        const wrappedRound = idx + 1 >= order.length;
        if (wrappedRound && prev.config.autoPhotoPrompt) {
          setRoundJustCompleted(prev.round);
        }

        const entry = makeDelta(
          prev,
          'income',
          `${NATION_META[active].short} получил +${total} IPC → ход ${NATION_META[nextNation].short}`,
          { territoryIncome, bonusIpc, total }
        );

        return {
          ...prev,
          round: wrappedRound ? prev.round + 1 : prev.round,
          activeNation: nextNation,
          phase: 'purchase_units',
          nations: {
            ...prev.nations,
            [active]: { ...prev.nations[active], ipcTreasury: prev.nations[active].ipcTreasury + total },
          },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, 'Сбор дохода и смена хода');
    },
    [commit]
  );

  const applyPhotoDelta = useCallback(
    (zoneId: string, nation: NationId, detectedUnits: UnitMap, mode: 'replace' | 'add') => {
      commit((prev) => {
        const zone = prev.zones[zoneId];
        if (!zone) return prev;
        const existing = zone.units[nation] ?? {};
        const nextMap: UnitMap = mode === 'replace' ? {} : { ...existing };
        for (const [ut, cnt] of Object.entries(detectedUnits)) {
          if ((cnt ?? 0) > 0) nextMap[ut as UnitType] = (nextMap[ut as UnitType] ?? 0) + (cnt ?? 0);
        }
        const entry = makeDelta(prev, 'photo_import', `Фото-сверка (${mode}) → ${zone.name} (${NATION_META[nation].short})`, {
          zoneId,
          nation,
          detectedUnits,
          mode,
        });
        return {
          ...prev,
          zones: { ...prev.zones, [zoneId]: { ...zone, units: { ...zone.units, [nation]: nextMap } } },
          history: [entry, ...prev.history].slice(0, 120),
        };
      }, `Фото-сверка ${zoneId}`);
    },
    [commit]
  );

  const importStateJson = useCallback(
    (jsonStr: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(jsonStr) as GameState;
        if (!parsed || parsed.version !== '1.0.0' || !parsed.zones || !parsed.nations) {
          return { ok: false, error: 'Неверный формат JSON (ожидается state.schema.json v1.0.0).' };
        }
        commit(() => ({
          ...parsed,
          config: {
            started: true,
            language: 'en',
            playerNation: parsed.activeNation,
            assistAllies: true,
            guidedStepMode: true,
            autoPhotoPrompt: true,
            ...(parsed.config as Partial<GameConfig> | undefined),
          },
          recording: parsed.recording ?? [],
        }), 'Импорт JSON');
        return { ok: true };
      } catch (e) {
        return { ok: false, error: `Ошибка JSON: ${(e as Error).message}` };
      }
    },
    [commit]
  );

  return {
    state,
    canUndo: undoStack.length > 0,
    hasSavedProgress: state.history.length > 0 || state.recording.length > 0 || state.round > 1,
    roundJustCompleted,
    dismissRoundPhotoPrompt: () => setRoundJustCompleted(null),
    undo,
    startNewGame,
    resumeGame,
    openSetup,
    updateConfig,
    restoreKeyframe,
    setPhase,
    nextPhase,
    finishOpponentTurn,
    setActiveNation,
    switchRuleset,
    adjustZoneUnit,
    setZoneOwner,
    purchaseUnits,
    moveUnits,
    applyCombatResolution,
    mobilizeQueuedUnits,
    collectIncomeAndEndTurn,
    applyPhotoDelta,
    importStateJson,
  };
}
