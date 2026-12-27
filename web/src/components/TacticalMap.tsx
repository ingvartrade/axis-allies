import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Crosshair,
  Eye,
  EyeOff,
  Maximize2,
  MoveRight,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getMapBundle, getUnitCatalog, NATION_META } from '../data/rulesets';
import { nationName, t, unitName } from '../i18n';
import { GameState, NationId, RecommendedAttack, UnitMap, UnitType } from '../types/game';
import { UnitIcon } from './UnitIcon';

export interface MapArrow {
  id: string;
  from: string;
  to: string;
  kind: 'combat' | 'non_combat' | 'advisor';
  label: string;
}

const OWNER_TINTS: Record<NationId, string> = {
  ussr: '#E8B8AF',
  germany: '#C7CCD1',
  uk: '#E8DCAB',
  japan: '#EBC7A4',
  usa: '#BFD8B8',
  italy: '#D4DFAF',
};

interface Props {
  state: GameState;
  selectedZoneId: string;
  advisorArrows: RecommendedAttack[];
  onSelectZone: (zoneId: string) => void;
  onExecuteMove: (
    from: string,
    to: string,
    nation: NationId,
    units: UnitMap,
    kind: 'combat_move' | 'non_combat_move'
  ) => void;
  onOpenCombat: (zoneId: string) => void;
}

function summarizeUnits(units: UnitMap, catalog: ReturnType<typeof getUnitCatalog>, maxItems = 3): string {
  const parts = Object.entries(units)
    .filter(([, c]) => (c ?? 0) > 0)
    .map(([u, c]) => `${c}${catalog[u as UnitType]?.short ?? u}`);
  return parts.slice(0, maxItems).join(' ') + (parts.length > maxItems ? '…' : '');
}

export const TacticalMap: React.FC<Props> = ({
  state,
  selectedZoneId,
  advisorArrows,
  onSelectZone,
  onExecuteMove,
  onOpenCombat,
}) => {
  const bundle = useMemo(() => getMapBundle(state.rulesetId), [state.rulesetId]);
  const catalog = useMemo(() => getUnitCatalog(state.rulesetId), [state.rulesetId]);
  const lang = state.config?.language ?? 'en';

  const geomMap = useMemo(() => {
    const m: Record<string, (typeof bundle.zones)[number]> = {};
    for (const z of bundle.zones) m[z.id] = z;
    return m;
  }, [bundle]);

  // Camera state: viewBox (vx, vy, vw, vh) for crisp vector zoom & pan
  const [zoom, setZoom] = useState<number>(2.2);
  const [center, setCenter] = useState<{ x: number; y: number }>({
    x: bundle.width * 0.56,
    y: bundle.height * 0.36,
  });

  // Reset camera nicely on Europe/Eastern Front when switching 1941 <-> 1942
  useEffect(() => {
    setZoom(2.2);
    setCenter({ x: bundle.width * 0.56, y: bundle.height * 0.36 });
  }, [bundle.rulesetId, bundle.width, bundle.height]);

  const [fromZone, setFromZone] = useState<string | null>(null);
  const [toZone, setToZone] = useState<string | null>(null);
  const [moveDraft, setMoveDraft] = useState<UnitMap>({});
  const [showAdvisor, setShowAdvisor] = useState(true);

  // Pointer pan & pinch-zoom refs
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origCx: number;
    origCy: number;
    pinchDist: number | null;
    origZoom: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origCx: 0,
    origCy: 0,
    pinchDist: null,
    origZoom: 1,
  });

  const clampCamera = (cx: number, cy: number, z: number) => {
    const nextZ = Math.max(1.0, Math.min(6.0, z));
    const vw = bundle.width / nextZ;
    const vh = bundle.height / nextZ;
    const clampedX = Math.max(vw / 2, Math.min(bundle.width - vw / 2, cx));
    const clampedY = Math.max(vh / 2, Math.min(bundle.height - vh / 2, cy));
    return { x: clampedX, y: clampedY, z: nextZ };
  };

  const applyZoom = (factor: number) => {
    const next = clampCamera(center.x, center.y, zoom * factor);
    setZoom(next.z);
    setCenter({ x: next.x, y: next.y });
  };

  const jumpToTheater = (fx: number, fy: number, targetZoom: number) => {
    const next = clampCamera(bundle.width * fx, bundle.height * fy, targetZoom);
    setZoom(next.z);
    setCenter({ x: next.x, y: next.y });
  };

  const vw = bundle.width / zoom;
  const vh = bundle.height / zoom;
  const vx = center.x - vw / 2;
  const vy = center.y - vh / 2;

  // Mouse wheel zoom
  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.22 : 0.82;
    applyZoom(factor);
  };

  // Pointer drag pan
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origCx: center.x,
      origCy: center.y,
      pinchDist: null,
      origZoom: zoom,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active || !svgRef.current) return;
    const dxPx = e.clientX - dragRef.current.startX;
    const dyPx = e.clientY - dragRef.current.startY;
    if (Math.hypot(dxPx, dyPx) > 5) dragRef.current.moved = true;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = vw / Math.max(1, rect.width);
    const scaleY = vh / Math.max(1, rect.height);
    const next = clampCamera(
      dragRef.current.origCx - dxPx * scaleX,
      dragRef.current.origCy - dyPx * scaleY,
      zoom
    );
    setCenter({ x: next.x, y: next.y });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  // Touch pinch-to-zoom
  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      if (dragRef.current.pinchDist === null) {
        dragRef.current.pinchDist = dist;
        dragRef.current.origZoom = zoom;
      } else {
        const ratio = dist / Math.max(10, dragRef.current.pinchDist);
        const next = clampCamera(center.x, center.y, dragRef.current.origZoom * ratio);
        setZoom(next.z);
        setCenter({ x: next.x, y: next.y });
      }
    }
  };

  const handleTouchEnd = () => {
    dragRef.current.pinchDist = null;
  };

  // Build arrows
  const arrows = useMemo<MapArrow[]>(() => {
    const list: MapArrow[] = [];
    for (const h of state.history) {
      if (h.round !== state.round || h.kind !== 'move') continue;
      const p = h.payload as { fromZoneId?: string; toZoneId?: string; unitsToMove?: UnitMap };
      if (p.fromZoneId && p.toZoneId) {
        list.push({
          id: h.id,
          from: p.fromZoneId,
          to: p.toZoneId,
          kind: h.phase === 'combat_move' ? 'combat' : 'non_combat',
          label: p.unitsToMove ? summarizeUnits(p.unitsToMove, catalog, 2) : 'Ход',
        });
      }
    }
    if (showAdvisor) {
      advisorArrows.forEach((atk, idx) => {
        const src = atk.fromZones[0];
        if (src && atk.targetZone) {
          list.push({
            id: `adv-${idx}`,
            from: src,
            to: atk.targetZone,
            kind: 'advisor',
            label: `${Math.round(atk.winProb * 100)}%${atk.isDeadZoneTrade ? '!' : ''}`,
          });
        }
      });
    }
    if (fromZone && toZone && fromZone !== toZone) {
      const target = state.zones[toZone];
      const mySide = NATION_META[state.activeNation].side;
      const isEnemy =
        (target?.owner && NATION_META[target.owner].side !== mySide) ||
        Object.entries(target?.units ?? {}).some(
          ([n, m]) =>
            NATION_META[n as NationId]?.side !== mySide &&
            Object.values(m ?? {}).some((c) => (c ?? 0) > 0)
        );
      list.push({
        id: 'draft-preview',
        from: fromZone,
        to: toZone,
        kind: isEnemy ? 'combat' : 'non_combat',
        label: Object.keys(moveDraft).length > 0 ? summarizeUnits(moveDraft, catalog, 2) : 'Цель',
      });
    }
    return list;
  }, [state.history, state.round, state.zones, state.activeNation, advisorArrows, showAdvisor, fromZone, toZone, moveDraft, catalog]);

  const handleZoneClick = (zoneId: string) => {
    if (dragRef.current.moved) return;
    onSelectZone(zoneId);
    if (fromZone && fromZone !== zoneId) {
      setToZone(zoneId);
      const avail = state.zones[fromZone]?.units[state.activeNation] ?? {};
      const prefill: UnitMap = {};
      for (const [ut, cnt] of Object.entries(avail)) {
        if ((cnt ?? 0) > 0 && ut !== 'aa_gun') prefill[ut as UnitType] = cnt;
      }
      setMoveDraft(prefill);
    }
  };

  const selectedZone = state.zones[selectedZoneId] ?? Object.values(state.zones)[0];
  const availableInFrom = fromZone ? state.zones[fromZone]?.units[state.activeNation] ?? {} : {};
  const isTargetEnemy = useMemo(() => {
    if (!toZone) return false;
    const z = state.zones[toZone];
    if (!z) return false;
    const mySide = NATION_META[state.activeNation].side;
    if (z.owner && NATION_META[z.owner].side !== mySide) return true;
    return Object.entries(z.units).some(
      ([n, m]) =>
        NATION_META[n as NationId]?.side !== mySide &&
        Object.values(m ?? {}).some((c) => (c ?? 0) > 0)
    );
  }, [toZone, state.zones, state.activeNation]);

  const adjustMove = (ut: UnitType, delta: number, max: number) => {
    setMoveDraft((prev) => {
      const next = Math.max(0, Math.min(max, (prev[ut] ?? 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[ut];
      else copy[ut] = next;
      return copy;
    });
  };

  // Scale text & stroke smoothly inversely with zoom so labels stay razor-sharp at any magnification
  const invScale = 1 / zoom;

  const orderedZones = useMemo(() => {
    const all = Object.values(state.zones);
    return [...all.filter((z) => z.kind === 'sea'), ...all.filter((z) => z.kind === 'land')];
  }, [state.zones]);

  return (
    <div className="col">
      {/* Theater Jump & Zoom Controls */}
      <div className="card subtle" style={{ padding: '8px 10px' }}>
        <div className="row-between" style={{ marginBottom: 6 }}>
          <span className="card-title">
            {state.rulesetId === '1941' ? '1941 (120)' : '1942 2nd Ed (161)'} · {zoom.toFixed(1)}×
          </span>
          <div className="row" style={{ gap: 4 }}>
            <button className="btn sm" onClick={() => applyZoom(1.35)} title={t(lang, 'zoomInTip')} aria-label={t(lang, 'zoomInTip')}>
              <ZoomIn size={14} />
            </button>
            <button className="btn sm" onClick={() => applyZoom(0.74)} title={t(lang, 'zoomOutTip')} aria-label={t(lang, 'zoomOutTip')}>
              <ZoomOut size={14} />
            </button>
            <button className="btn sm" onClick={() => jumpToTheater(0.5, 0.5, 1.0)} title={t(lang, 'fitWorldTip')} aria-label={t(lang, 'fitWorldTip')}>
              <Maximize2 size={14} />
            </button>
            <button className="btn sm" onClick={() => setShowAdvisor((v) => !v)} title="Toggle advisor arrows">
              {showAdvisor ? <Eye size={13} /> : <EyeOff size={13} />} ({advisorArrows.length})
            </button>
          </div>
        </div>

        <div className="chip-row">
          <button className="chip" onClick={() => jumpToTheater(0.5, 0.5, 1.0)}>{t(lang, 'world')}</button>
          <button className="chip" onClick={() => jumpToTheater(0.54, 0.34, 2.5)}>{t(lang, 'europeUssr')}</button>
          <button className="chip" onClick={() => jumpToTheater(0.32, 0.42, 2.3)}>{t(lang, 'atlanticUsa')}</button>
          <button className="chip" onClick={() => jumpToTheater(0.84, 0.52, 2.4)}>{t(lang, 'pacificAsia')}</button>
          <button className="chip" onClick={() => jumpToTheater(0.53, 0.68, 2.6)}>{t(lang, 'africaIndia')}</button>
        </div>
      </div>

      {/* Interactive Pan/Zoom Digitized World Map */}
      <div className="map-frame" style={{ touchAction: 'none' }}>
        <svg
          ref={svgRef}
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
          className="map-svg"
          style={{ height: 340, cursor: 'grab' }}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          role="img"
          aria-label="Оцифрованная карта Axis & Allies с зумом"
        >
          <defs>
            <marker id="arrow-combat" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#AA361E" />
            </marker>
            <marker id="arrow-move" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#253C0E" />
            </marker>
            <marker id="arrow-advisor" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#92400E" />
            </marker>
          </defs>

          <rect x={0} y={0} width={bundle.width} height={bundle.height} fill="#C8DCE8" />

          {/* All real territory & sea zone polygons */}
          {orderedZones.map((z) => {
            const g = geomMap[z.id];
            if (!g || g.paths.length === 0) return null;
            const isSelected = z.id === selectedZoneId;
            const isFrom = z.id === fromZone;
            const isTo = z.id === toZone;

            const fill =
              z.kind === 'sea'
                ? isSelected || isTo
                  ? '#AECBD9'
                  : '#CFE1EC'
                : z.owner
                  ? OWNER_TINTS[z.owner]
                  : '#EAE6D8';

            const stroke = isFrom
              ? '#253C0E'
              : isTo
                ? '#AA361E'
                : isSelected
                  ? '#1B1C18'
                  : z.kind === 'sea'
                    ? '#89A6B8'
                    : '#6A6E61';

            const strokeWidth = (isFrom || isTo || isSelected ? 3.2 : z.kind === 'sea' ? 0.9 : 1.3) * invScale;

            return (
              <g key={z.id} onClick={() => handleZoneClick(z.id)} style={{ cursor: 'pointer' }}>
                {g.paths.map((d, i) => (
                  <path
                    key={i}
                    d={d}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                    strokeDasharray={z.kind === 'sea' ? `${4 * invScale} ${3 * invScale}` : undefined}
                  />
                ))}
              </g>
            );
          })}

          {/* Dynamic Level-of-Detail Unit & Territory Badges */}
          {orderedZones.map((z) => {
            const g = geomMap[z.id];
            if (!g || (g.cx === 0 && g.cy === 0)) return null;

            // Flatten all units in this block
            const nationStacks = Object.entries(z.units)
              .map(([nId, uMap]) => {
                const cnt = Object.values(uMap ?? {}).reduce((a, b) => a + (b ?? 0), 0);
                return { nation: nId as NationId, count: cnt, summary: summarizeUnits(uMap ?? {}, catalog, 3) };
              })
              .filter((s) => s.count > 0);

            const totalUnits = nationStacks.reduce((s, x) => s + x.count, 0);
            const showDetailed = zoom >= 2.1;
            const showBadge = totalUnits > 0 || (showDetailed && z.kind === 'land' && z.ipc > 0) || z.id === selectedZoneId;
            if (!showBadge) return null;

            const primaryColor = nationStacks[0]
              ? NATION_META[nationStacks[0].nation].color
              : z.owner
                ? NATION_META[z.owner].color
                : '#4F6D84';

            const fontSize = 11 * invScale;
            const subFontSize = 9.5 * invScale;
            const padX = 5 * invScale;

            if (!showDetailed) {
              // Compact zoomed-out counter pill
              const r = 10 * invScale;
              return (
                <g
                  key={`lbl-${z.id}`}
                  transform={`translate(${g.cx}, ${g.cy})`}
                  style={{ pointerEvents: 'none' }}
                >
                  <circle r={r} fill={primaryColor} stroke="#FAFAF2" strokeWidth={1.5 * invScale} />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={fontSize}
                    fontWeight={700}
                    fontFamily="PT Mono, monospace"
                    fill="#FFFFFF"
                  >
                    {totalUnits}
                  </text>
                </g>
              );
            }

            // Zoomed-in detailed block card showing territory name + exact units
            const unitLine = nationStacks.map((s) => s.summary).join(' | ');
            const shortName = z.name.length > 16 ? z.name.slice(0, 15) + '…' : z.name;
            const boxW = Math.max(shortName.length * 6.2, unitLine.length * 5.6, 52) * invScale + padX * 2;
            const boxH = (unitLine ? 27 : 16) * invScale;

            return (
              <g
                key={`lbl-${z.id}`}
                transform={`translate(${g.cx}, ${g.cy})`}
                style={{ pointerEvents: 'none' }}
              >
                <rect
                  x={-boxW / 2}
                  y={-boxH / 2}
                  width={boxW}
                  height={boxH}
                  rx={3 * invScale}
                  fill="rgba(250, 250, 242, 0.92)"
                  stroke={primaryColor}
                  strokeWidth={1.3 * invScale}
                />
                <text
                  y={unitLine ? -4.5 * invScale : 0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={subFontSize}
                  fontWeight={700}
                  fontFamily="PT Sans, sans-serif"
                  fill="#1B1C18"
                >
                  {shortName}{z.kind === 'land' && z.ipc > 0 ? ` (${z.ipc})` : ''}
                </text>
                {unitLine && (
                  <text
                    y={6.5 * invScale}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={subFontSize}
                    fontWeight={700}
                    fontFamily="PT Mono, monospace"
                    fill={primaryColor}
                  >
                    {unitLine}
                  </text>
                )}
              </g>
            );
          })}

          {/* Curved Move & Advisor Arrows */}
          {arrows.map((a) => {
            const p1 = geomMap[a.from];
            const p2 = geomMap[a.to];
            if (!p1 || !p2) return null;
            const dx = p2.cx - p1.cx;
            const dy = p2.cy - p1.cy;
            const len = Math.hypot(dx, dy) || 1;
            const mx = (p1.cx + p2.cx) / 2 - (dy / len) * (20 * invScale);
            const my = (p1.cy + p2.cy) / 2 + (dx / len) * (20 * invScale);
            const color = a.kind === 'combat' ? '#AA361E' : a.kind === 'advisor' ? '#92400E' : '#253C0E';
            const markerId =
              a.kind === 'combat' ? 'url(#arrow-combat)' : a.kind === 'advisor' ? 'url(#arrow-advisor)' : 'url(#arrow-move)';

            return (
              <g key={a.id} style={{ pointerEvents: 'none' }}>
                <path
                  d={`M ${p1.cx} ${p1.cy} Q ${mx} ${my} ${p2.cx} ${p2.cy}`}
                  fill="none"
                  stroke={color}
                  strokeWidth={3.2 * invScale}
                  strokeDasharray={a.kind === 'non_combat' ? `${6 * invScale} ${4 * invScale}` : a.kind === 'advisor' ? `${3 * invScale} ${3 * invScale}` : undefined}
                  markerEnd={markerId}
                />
                <g transform={`translate(${mx}, ${my})`}>
                  <rect
                    x={-26 * invScale}
                    y={-9 * invScale}
                    width={52 * invScale}
                    height={18 * invScale}
                    rx={3 * invScale}
                    fill={a.kind === 'combat' ? '#FFDAD3' : a.kind === 'advisor' ? '#FEF3C7' : '#CEECAD'}
                    stroke={color}
                    strokeWidth={1.2 * invScale}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={9.5 * invScale}
                    fontWeight={700}
                    fontFamily="PT Mono, monospace"
                    fill="#1B1C18"
                  >
                    {a.label}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 10px',
            background: '#F4F4EC',
            borderTop: '1px solid #C4C8BA',
            fontSize: 11,
            color: '#44483E',
          }}
        >
          <span>{t(lang, 'mapZoomHint')}</span>
          <span><strong style={{ color: '#AA361E' }}>━━▶</strong> Combat · <strong style={{ color: '#253C0E' }}>┄┄▶</strong> Move</span>
        </div>
      </div>

      {/* Selected Block Inspector: exact forces inside the tapped territory/sea zone */}
      {selectedZone && (
        <div className="card">
          <div className="card-header">
            <div>
              <span className="card-title">
                {selectedZone.kind === 'sea' ? t(lang, 'seaZone') : t(lang, 'territory')}
                {selectedZone.isCapital ? ` · ${t(lang, 'capital')}` : ''}
                {selectedZone.hasIndustrialComplex ? ` · ${t(lang, 'factory')}` : ''}
              </span>
              <h3 className="headline" style={{ margin: '2px 0 0', fontSize: 17 }}>
                {selectedZone.name} {selectedZone.kind === 'land' ? `(${selectedZone.ipc} IPC)` : ''}
              </h3>
            </div>
            {selectedZone.owner && (
              <span className="badge" style={{ borderColor: NATION_META[selectedZone.owner].color }}>
                {NATION_META[selectedZone.owner].short}
              </span>
            )}
          </div>

          {/* Exact units breakdown per nation */}
          {Object.entries(selectedZone.units).filter(([, m]) => Object.values(m ?? {}).some((c) => (c ?? 0) > 0)).length === 0 ? (
            <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>{t(lang, 'noUnitsInBlock')}</div>
          ) : (
            <div className="col" style={{ gap: 6, marginBottom: 10 }}>
              {Object.entries(selectedZone.units).map(([nId, uMap]) => {
                const entries = Object.entries(uMap ?? {}).filter(([, c]) => (c ?? 0) > 0);
                if (entries.length === 0) return null;
                const meta = NATION_META[nId as NationId];
                return (
                  <div key={nId} className="stat-box" style={{ padding: '7px 10px' }}>
                    <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 2, background: meta.color }} />
                      <strong style={{ fontSize: 12 }}>{nationName(lang, nId as NationId)}</strong>
                    </div>
                    <div className="chip-row" style={{ flexWrap: 'wrap' }}>
                      {entries.map(([ut, cnt]) => (
                        <span key={ut} className="badge mono">
                          <UnitIcon type={ut as UnitType} size={14} color={meta.color} /> {cnt}× {unitName(lang, ut as UnitType)}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid-2">
            <button
              className="btn sm primary"
              onClick={() => {
                setFromZone(selectedZone.id);
                setToZone(null);
                setMoveDraft({});
              }}
              disabled={!Object.values(selectedZone.units[state.activeNation] ?? {}).some((c) => (c ?? 0) > 0)}
            >
              <MoveRight size={14} /> {t(lang, 'moveFromHere')} ({NATION_META[state.activeNation].short})
            </button>
            <button className="btn sm" onClick={() => onOpenCombat(selectedZone.id)}>
              <Crosshair size={14} /> {t(lang, 'sendToCombat')}
            </button>
          </div>
          {fromZone && !toZone && (
            <div className="badge warn" style={{ marginTop: 8, width: '100%', padding: 6 }}>
              {t(lang, 'startSelectedHint')}
            </div>
          )}
        </div>
      )}

      {/* Inline Move Builder when From -> To selected */}
      {fromZone && toZone && (
        <div className="card emphasized">
          <div className="card-header">
            <div>
              <span className="card-title" style={{ color: isTargetEnemy ? 'var(--secondary)' : 'var(--primary)' }}>
                {isTargetEnemy ? t(lang, 'combatArrow') : t(lang, 'nonCombatArrow')}
              </span>
              <h3 className="headline" style={{ margin: '2px 0 0', fontSize: 16 }}>
                {state.zones[fromZone]?.name} <ArrowRight size={14} style={{ verticalAlign: -2 }} /> {state.zones[toZone]?.name}
              </h3>
            </div>
            <button
              className="btn sm"
              onClick={() => {
                setFromZone(null);
                setToZone(null);
                setMoveDraft({});
              }}
            >
              <RotateCcw size={13} />
            </button>
          </div>

          <div className="col" style={{ gap: 6, marginBottom: 10 }}>
            {Object.entries(availableInFrom).map(([ut, avail]) => {
              const st = catalog[ut as UnitType];
              const moving = moveDraft[ut as UnitType] ?? 0;
              return (
                <div className="unit-row" key={ut} style={{ padding: '7px 10px' }}>
                  <div className="row">
                    <UnitIcon type={ut as UnitType} size={20} color="var(--primary)" />
                    <div className="unit-label">
                      <span className="unit-name" style={{ fontSize: 14 }}>{unitName(lang, ut as UnitType)}</span>
                      <span className="unit-sub">{t(lang, 'available')}: {avail} · A:{st.attack} D:{st.defense}</span>
                    </div>
                  </div>
                  <div className="stepper">
                    <button className="step-btn" onClick={() => adjustMove(ut as UnitType, -1, avail ?? 0)}>−</button>
                    <span className="step-val">{moving}</span>
                    <button className="step-btn" onClick={() => adjustMove(ut as UnitType, 1, avail ?? 0)}>+</button>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            className={`btn block ${isTargetEnemy ? 'danger' : 'primary'}`}
            disabled={Object.keys(moveDraft).length === 0}
            onClick={() => {
              onExecuteMove(
                fromZone,
                toZone,
                state.activeNation,
                moveDraft,
                isTargetEnemy ? 'combat_move' : 'non_combat_move'
              );
              setFromZone(null);
              setToZone(null);
              setMoveDraft({});
            }}
          >
            <MoveRight size={15} /> {t(lang, 'confirmArrow')}
          </button>
        </div>
      )}
    </div>
  );
};
