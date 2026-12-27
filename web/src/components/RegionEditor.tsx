import React, { useMemo, useState } from 'react';
import { Crosshair, MapPin, Search, Waves } from 'lucide-react';
import { ALL_UNIT_TYPES, getTurnOrder, getUnitCatalog, NATION_META } from '../data/rulesets';
import { nationName, t, unitName } from '../i18n';
import { GameState, NationId, UnitType } from '../types/game';
import { UnitIcon } from './UnitIcon';

interface Props {
  state: GameState;
  onAdjustUnit: (zoneId: string, nation: NationId, unitType: UnitType, delta: number) => void;
  onSetOwner: (zoneId: string, owner: NationId | null) => void;
  onSendToCombat: (zoneId: string) => void;
}

export const RegionEditor: React.FC<Props> = ({ state, onAdjustUnit, onSetOwner, onSendToCombat }) => {
  const [query, setQuery] = useState('');
  const [filterKind, setFilterKind] = useState<'all' | 'land' | 'sea'>('all');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('west_russia');
  const [editNation, setEditNation] = useState<NationId>(state.activeNation);

  const catalog = useMemo(() => getUnitCatalog(state.rulesetId), [state.rulesetId]);
  const nations = useMemo(() => getTurnOrder(state.rulesetId), [state.rulesetId]);
  const lang = state.config?.language ?? 'en';

  const filteredZones = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(state.zones).filter((z) => {
      if (filterKind !== 'all' && z.kind !== filterKind) return false;
      if (!q) return true;
      return z.name.toLowerCase().includes(q) || z.id.toLowerCase().includes(q);
    });
  }, [state.zones, query, filterKind]);

  const zone = state.zones[selectedZoneId] ?? Object.values(state.zones)[0];
  const visibleUnits = ALL_UNIT_TYPES.filter((ut) => {
    const d = catalog[ut].domain;
    return zone.kind === 'sea' ? d === 'sea' || d === 'air' : d === 'land' || d === 'air';
  });

  const zoneTotalUnits = (zoneId: string) => {
    const z = state.zones[zoneId];
    if (!z) return 0;
    return Object.values(z.units).reduce(
      (sum, uMap) => sum + Object.values(uMap ?? {}).reduce((a, b) => a + (b ?? 0), 0),
      0
    );
  };

  return (
    <div className="col">
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <Search size={18} className="muted" />
          <input
            className="input"
            placeholder={t(lang, 'searchZonePlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="chip-row" style={{ marginBottom: 8 }}>
          <button className={`chip ${filterKind === 'all' ? 'active' : ''}`} onClick={() => setFilterKind('all')}>
            {t(lang, 'all')} ({Object.keys(state.zones).length})
          </button>
          <button className={`chip ${filterKind === 'land' ? 'active' : ''}`} onClick={() => setFilterKind('land')}>
            <MapPin size={13} /> {t(lang, 'land')}
          </button>
          <button className={`chip ${filterKind === 'sea' ? 'active' : ''}`} onClick={() => setFilterKind('sea')}>
            <Waves size={13} /> {t(lang, 'sea')}
          </button>
        </div>

        <div className="chip-row">
          {filteredZones.map((z) => (
            <button
              key={z.id}
              className={`chip ${z.id === zone.id ? 'active' : ''}`}
              onClick={() => setSelectedZoneId(z.id)}
            >
              {z.name} • {zoneTotalUnits(z.id)}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>{zone.name}</h2>
            <div className="muted" style={{ fontSize: 12 }}>
              {zone.kind === 'land' ? `Суша • ${zone.ipc} IPC` : 'Морская зона'}
              {zone.hasIndustrialComplex ? ' • Завод (IC)' : ''}
              {zone.isCapital ? ' • Столица' : ''}
            </div>
          </div>
          <button className="btn sm primary" onClick={() => onSendToCombat(zone.id)}>
            <Crosshair size={14} /> {t(lang, 'inCombat')}
          </button>
        </div>

        {zone.kind === 'land' && (
          <div className="row-between" style={{ marginBottom: 10 }}>
            <span className="muted" style={{ fontSize: 13 }}>{t(lang, 'owner')}:</span>
            <select
              className="select"
              style={{ width: 'auto', minHeight: 38 }}
              value={zone.owner ?? ''}
              onChange={(e) => onSetOwner(zone.id, (e.target.value || null) as NationId | null)}
            >
              <option value="">Neutral</option>
              {nations.map((n) => (
                <option key={n} value={n}>
                  {nationName(lang, n)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
          {t(lang, 'editNationUnits')}
        </div>
        <div className="chip-row" style={{ marginBottom: 8 }}>
          {nations.map((n) => {
            const cnt = Object.values(zone.units[n] ?? {}).reduce((a, b) => a + (b ?? 0), 0);
            return (
              <button
                key={n}
                className={`chip ${editNation === n ? 'active' : ''}`}
                onClick={() => setEditNation(n)}
              >
                <span style={{ width: 8, height: 8, borderRadius: 99, background: NATION_META[n].color }} />
                {NATION_META[n].short} ({cnt})
              </button>
            );
          })}
        </div>

        {visibleUnits.map((ut) => {
          const st = catalog[ut];
          const count = zone.units[editNation]?.[ut] ?? 0;
          return (
            <div className="unit-row" key={ut}>
              <div className="row" style={{ minWidth: 0 }}>
                <UnitIcon type={ut} size={22} color={NATION_META[editNation].color} />
                <div className="unit-label">
                  <span className="unit-name">{unitName(lang, ut)}</span>
                  <span className="unit-sub">A:{st.attack} D:{st.defense} M:{st.movement} • {st.cost} IPC</span>
                </div>
              </div>
              <div className="stepper">
                <button className="step-btn" onClick={() => onAdjustUnit(zone.id, editNation, ut, -1)}>-1</button>
                <span className="step-val">{count}</span>
                <button className="step-btn" onClick={() => onAdjustUnit(zone.id, editNation, ut, 1)}>+1</button>
                <button className="step-btn preset" onClick={() => onAdjustUnit(zone.id, editNation, ut, 5)}>+5</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
