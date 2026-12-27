import map1941Raw from './maps/map_1941.json';
import map1942Raw from './maps/map_1942.json';
import { Edge, GameState, NationId, NationState, RulesetId, Side, UnitMap, UnitStats, UnitType, Zone } from '../types/game';

export interface DigitizedZoneGeometry {
  id: string;
  name: string;
  kind: 'land' | 'sea';
  cx: number;
  cy: number;
  paths: string[];
}

export interface DigitizedMapBundle {
  rulesetId: string;
  width: number;
  height: number;
  treasuries: Record<NationId, number>;
  zones: Array<
    DigitizedZoneGeometry & {
      ipc: number;
      owner: NationId | null;
      isCapital: boolean;
      isVictoryCity: boolean;
      hasIndustrialComplex: boolean;
      units: Partial<Record<NationId, UnitMap>>;
    }
  >;
  edges: Edge[];
}

const MAP_1941 = map1941Raw as unknown as DigitizedMapBundle;
const MAP_1942 = map1942Raw as unknown as DigitizedMapBundle;

export function getMapBundle(ruleset: RulesetId): DigitizedMapBundle {
  return ruleset === '1941' ? MAP_1941 : MAP_1942;
}

export const NATION_META: Record<NationId, { name: string; side: Side; color: string; short: string }> = {
  ussr: { name: 'СССР (USSR)', side: 'allies', color: '#B33224', short: 'USSR' },
  germany: { name: 'Германия', side: 'axis', color: '#4B5563', short: 'GER' },
  uk: { name: 'Британия (UK)', side: 'allies', color: '#A67C2E', short: 'UK' },
  japan: { name: 'Япония', side: 'axis', color: '#C96A22', short: 'JPN' },
  usa: { name: 'США (USA)', side: 'allies', color: '#3F6B36', short: 'USA' },
  italy: { name: 'Италия', side: 'axis', color: '#6E7F3B', short: 'ITA' },
};

export const ALL_UNIT_TYPES: UnitType[] = [
  'infantry',
  'artillery',
  'tank',
  'aa_gun',
  'fighter',
  'bomber',
  'transport',
  'submarine',
  'destroyer',
  'cruiser',
  'carrier',
  'battleship',
];

export function getTurnOrder(ruleset: RulesetId): NationId[] {
  return ruleset === 'anniversary'
    ? ['ussr', 'germany', 'uk', 'japan', 'usa', 'italy']
    : ['ussr', 'germany', 'uk', 'japan', 'usa'];
}

export function getUnitCatalog(ruleset: RulesetId): Record<UnitType, UnitStats> {
  const tankCost = ruleset === '1942' ? 6 : ruleset === '1941' ? 6 : 5;
  const battleshipCost = ruleset === '1941' ? 16 : 20;
  const carrierCost = ruleset === '1941' ? 12 : 14;
  return {
    infantry: { type: 'infantry', label: 'Пехота', short: 'INF', cost: 3, attack: 1, defense: 2, movement: 1, hp: 1, domain: 'land' },
    artillery: { type: 'artillery', label: 'Артиллерия', short: 'ART', cost: 4, attack: 2, defense: 2, movement: 1, hp: 1, domain: 'land' },
    tank: { type: 'tank', label: 'Танки', short: 'TNK', cost: tankCost, attack: 3, defense: 3, movement: 2, hp: 1, domain: 'land' },
    aa_gun: { type: 'aa_gun', label: 'ПВО (AA)', short: 'AA', cost: 5, attack: 0, defense: 0, movement: 1, hp: 1, domain: 'land', isAa: true },
    fighter: { type: 'fighter', label: 'Истребители', short: 'FTR', cost: 10, attack: 3, defense: 4, movement: 4, hp: 1, domain: 'air' },
    bomber: { type: 'bomber', label: 'Бомбардировщики', short: 'BMB', cost: 12, attack: 4, defense: 1, movement: 6, hp: 1, domain: 'air' },
    transport: { type: 'transport', label: 'Транспорт', short: 'TRN', cost: 7, attack: 0, defense: 0, movement: 2, hp: 1, domain: 'sea' },
    submarine: { type: 'submarine', label: 'Подлодка', short: 'SUB', cost: 6, attack: 2, defense: 1, movement: 2, hp: 1, domain: 'sea', isSub: true },
    destroyer: { type: 'destroyer', label: 'Эсминец', short: 'DD', cost: 8, attack: 2, defense: 2, movement: 2, hp: 1, domain: 'sea', isDestroyer: true },
    cruiser: { type: 'cruiser', label: 'Крейсер', short: 'CRU', cost: 12, attack: 3, defense: 3, movement: 2, hp: 1, domain: 'sea', canBombard: true },
    carrier: { type: 'carrier', label: 'Авианосец', short: 'CV', cost: carrierCost, attack: 1, defense: 2, movement: 2, hp: 1, domain: 'sea' },
    battleship: { type: 'battleship', label: 'Линкор', short: 'BB', cost: battleshipCost, attack: 4, defense: 4, movement: 2, hp: 2, domain: 'sea', canBombard: true },
  };
}

export function createInitialGameState(rulesetId: RulesetId): GameState {
  const bundle = getMapBundle(rulesetId);
  const isAnniv = rulesetId === 'anniversary';

  const nations: Record<NationId, NationState> = {
    ussr: { id: 'ussr', side: 'allies', ipcTreasury: bundle.treasuries.ussr || 24, mobilizationQueue: {} },
    germany: { id: 'germany', side: 'axis', ipcTreasury: bundle.treasuries.germany || 41, mobilizationQueue: {} },
    uk: { id: 'uk', side: 'allies', ipcTreasury: bundle.treasuries.uk || 30, mobilizationQueue: {} },
    japan: { id: 'japan', side: 'axis', ipcTreasury: bundle.treasuries.japan || 30, mobilizationQueue: {} },
    usa: { id: 'usa', side: 'allies', ipcTreasury: bundle.treasuries.usa || 42, mobilizationQueue: {} },
    italy: { id: 'italy', side: 'axis', ipcTreasury: isAnniv ? 10 : 0, mobilizationQueue: {} },
  };

  const zones: Record<string, Zone> = {};
  for (const z of bundle.zones) {
    zones[z.id] = {
      id: z.id,
      name: z.name,
      kind: z.kind,
      ipc: z.ipc,
      owner: z.owner,
      isCapital: z.isCapital,
      isVictoryCity: z.isVictoryCity,
      hasIndustrialComplex: z.hasIndustrialComplex,
      units: JSON.parse(JSON.stringify(z.units)),
    };
  }

  return {
    version: '1.0.0',
    rulesetId,
    round: 1,
    activeNation: 'ussr',
    phase: 'purchase_units',
    config: {
      started: false,
      language: 'en',
      playerNation: 'ussr',
      assistAllies: true,
      guidedStepMode: true,
      autoPhotoPrompt: true,
    },
    nations,
    zones,
    edges: bundle.edges,
    history: [],
    recording: [],
  };
}
