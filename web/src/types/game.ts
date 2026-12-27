export type RulesetId = '1941' | '1942' | 'anniversary';

export type NationId = 'ussr' | 'germany' | 'uk' | 'japan' | 'usa' | 'italy';

export type Side = 'axis' | 'allies';

export type Phase =
  | 'purchase_units'
  | 'combat_move'
  | 'conduct_combat'
  | 'non_combat_move'
  | 'mobilize_new_units'
  | 'collect_income';

export const PHASE_ORDER: Phase[] = [
  'purchase_units',
  'combat_move',
  'conduct_combat',
  'non_combat_move',
  'mobilize_new_units',
  'collect_income',
];

export const PHASE_LABELS: Record<Phase, string> = {
  purchase_units: '1. Purchase Units',
  combat_move: '2. Combat Move',
  conduct_combat: '3. Conduct Combat',
  non_combat_move: '4. Non-Combat Move',
  mobilize_new_units: '5. Mobilize New Units',
  collect_income: '6. Collect Income',
};

export type UnitType =
  | 'infantry'
  | 'artillery'
  | 'tank'
  | 'aa_gun'
  | 'fighter'
  | 'bomber'
  | 'transport'
  | 'submarine'
  | 'destroyer'
  | 'cruiser'
  | 'carrier'
  | 'battleship';

export type UnitDomain = 'land' | 'sea' | 'air';

export interface UnitStats {
  type: UnitType;
  label: string;
  short: string;
  cost: number;
  attack: number;
  defense: number;
  movement: number;
  hp: number;
  domain: UnitDomain;
  canBombard?: boolean;
  isSub?: boolean;
  isDestroyer?: boolean;
  isAa?: boolean;
}

export type ZoneKind = 'land' | 'sea';
export type EdgeKind = 'land' | 'sea' | 'coastal' | 'strait';

export interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
  controlled_by_zones?: string[];
}

export type UnitMap = Partial<Record<UnitType, number>>;

export interface Zone {
  id: string;
  name: string;
  kind: ZoneKind;
  ipc: number;
  owner: NationId | null;
  isCapital?: boolean;
  isVictoryCity?: boolean;
  hasIndustrialComplex?: boolean;
  units: Partial<Record<NationId, UnitMap>>;
}

export interface NationState {
  id: NationId;
  side: Side;
  ipcTreasury: number;
  mobilizationQueue: UnitMap;
}

export type DeltaKind =
  | 'purchase'
  | 'move'
  | 'combat_result'
  | 'mobilize'
  | 'income'
  | 'zone_edit'
  | 'photo_import';

export interface DeltaEntry {
  id: string;
  timestamp: string;
  round: number;
  nation: NationId;
  phase: Phase;
  kind: DeltaKind;
  summary: string;
  payload: Record<string, unknown>;
}

export interface RecordingKeyframe {
  id: string;
  timestamp: string;
  round: number;
  nation: NationId;
  phase: Phase;
  label: string;
  snapshot: Omit<GameState, 'history' | 'recording'>;
}

export interface GameConfig {
  started: boolean;
  language: 'en' | 'ru';
  playerNation: NationId;
  assistAllies: boolean;
  guidedStepMode: boolean;
  autoPhotoPrompt: boolean;
}

export interface GameState {
  version: '1.0.0';
  rulesetId: RulesetId;
  round: number;
  activeNation: NationId;
  phase: Phase;
  config: GameConfig;
  nations: Record<NationId, NationState>;
  zones: Record<string, Zone>;
  edges: Edge[];
  history: DeltaEntry[];
  recording: RecordingKeyframe[];
}

export interface CombatRequest {
  rulesetId: RulesetId;
  isSeaBattle: boolean;
  isAmphibious?: boolean;
  territoryIpc: number;
  attackers: UnitMap;
  defenders: UnitMap;
  bombardUnits?: UnitMap;
  trials?: number;
  seed?: number;
}

export interface Quantiles {
  p10: number;
  p50: number;
  p90: number;
}

export interface CombatResult {
  trials: number;
  attackerWinProb: number;
  defenderWinProb: number;
  drawProb: number;
  avgAttackerSurvivors: number;
  avgDefenderSurvivors: number;
  avgAttackerIpcLost: number;
  avgDefenderIpcLost: number;
  expectedIpcSwing: number;
  attackerLossQuantiles: Quantiles;
  defenderLossQuantiles: Quantiles;
  avgRounds: number;
  engineUsed?: 'rust-rayon' | 'local-ts';
}

export interface RecommendedAttack {
  fromZones: string[];
  targetZone: string;
  attackers: UnitMap;
  winProb: number;
  expectedIpcSwing: number;
  counterAttackRiskProb: number;
  isDeadZoneTrade: boolean;
  rationale: string;
  risk: string;
}

export interface AdvicePlan {
  score: number;
  style: string;
  recommendedPurchases: UnitMap;
  purchaseCost: number;
  attacks: RecommendedAttack[];
  nonCombatSummary: string[];
  rationale: string[];
  risks: string[];
}

export interface AdviceProgress {
  done: boolean;
  stoppedEarly: boolean;
  elapsedMs: number;
  budgetMs: number;
  progressPct: number;
  simulationsCompleted: number;
  bestPlans: AdvicePlan[];
  engineUsed: 'rust-rayon' | 'local-ts';
}
