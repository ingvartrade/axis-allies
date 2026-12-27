import React, { useMemo, useState } from 'react';
import { Camera, Check, ShieldAlert, Upload } from 'lucide-react';
import { ALL_UNIT_TYPES, getTurnOrder, getUnitCatalog, NATION_META } from '../data/rulesets';
import { GameState, NationId, UnitMap, UnitType } from '../types/game';

interface Props {
  state: GameState;
  onApplyPhotoDelta: (zoneId: string, nation: NationId, units: UnitMap, mode: 'replace' | 'add') => void;
}

/**
 * Lightweight on-device image color/contrast heuristic to seed a draft unit count.
 * Always requires mandatory manual verification & adjustment before applying to GameState.
 */
async function analyzeBoardPhotoDraft(file: File): Promise<{ draft: UnitMap; note: string }> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const w = 160;
  const h = Math.max(90, Math.round((bitmap.height / Math.max(1, bitmap.width)) * w));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { draft: { infantry: 3, tank: 1 }, note: 'Базовый черновик (canvas недоступен).' };

  ctx.drawImage(bitmap, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Measure high-contrast piece-like blobs as a rough heuristic seed
  let highContrastPixels = 0;
  let warmPixels = 0;
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread > 42) highContrastPixels++;
    if (r > g + 25 && r > b + 20) warmPixels++;
  }

  const ratio = highContrastPixels / (data.length / 16);
  const estInf = Math.max(1, Math.min(10, Math.round(ratio * 14)));
  const estArt = ratio > 0.25 ? Math.min(3, Math.round(ratio * 4)) : 0;
  const estTank = warmPixels > 60 ? Math.min(4, Math.round(warmPixels / 90)) : 1;

  const draft: UnitMap = { infantry: estInf };
  if (estArt > 0) draft.artillery = estArt;
  if (estTank > 0) draft.tank = estTank;

  return {
    draft,
    note: `Предварительная оценка по фото (${bitmap.width}×${bitmap.height}): найдено ~${estInf + estArt + estTank} фигурок. Обязательно проверьте и поправьте вручную перед применением.`,
  };
}

export const PhotoScanner: React.FC<Props> = ({ state, onApplyPhotoDelta }) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState<string>('west_russia');
  const [nation, setNation] = useState<NationId>(state.activeNation);
  const [mode, setMode] = useState<'replace' | 'add'>('replace');
  const [draft, setDraft] = useState<UnitMap | null>(null);
  const [note, setNote] = useState<string>('');
  const [confirmed, setConfirmed] = useState(false);

  const catalog = useMemo(() => getUnitCatalog(state.rulesetId), [state.rulesetId]);
  const nations = useMemo(() => getTurnOrder(state.rulesetId), [state.rulesetId]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setConfirmed(false);
    const res = await analyzeBoardPhotoDraft(file);
    setDraft(res.draft);
    setNote(res.note);
  };

  const adjustDraft = (ut: UnitType, delta: number) => {
    setDraft((prev) => {
      const base = prev ?? {};
      const next = Math.max(0, (base[ut] ?? 0) + delta);
      const copy = { ...base };
      if (next === 0) delete copy[ut];
      else copy[ut] = next;
      return copy;
    });
  };

  return (
    <div className="col">
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Camera size={15} style={{ verticalAlign: -2 }} /> Ввод по фото (с проверкой)
          </h2>
        </div>

        <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
          Сфотографируйте один сектор доски — система предложит черновик состава войск, а вы быстро проверите и исправите счётчики перед записью.
        </div>

        <label className="btn primary block" style={{ cursor: 'pointer' }}>
          <Upload size={16} /> Сделать фото или выбрать из галереи
          <input
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handleFile}
          />
        </label>

        {previewUrl && (
          <img
            src={previewUrl}
            alt="Фрагмент доски"
            style={{
              width: '100%',
              maxHeight: 220,
              objectFit: 'cover',
              borderRadius: 10,
              marginTop: 10,
              border: '1px solid var(--border)',
            }}
          />
        )}
      </div>

      {draft && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title text-warn">
              <ShieldAlert size={14} style={{ verticalAlign: -2 }} /> Экран проверки и корректировки
            </h3>
          </div>

          <div className="badge warn" style={{ marginBottom: 10, whiteSpace: 'normal', borderRadius: 10, padding: 8 }}>
            {note}
          </div>

          <div className="grid-2" style={{ marginBottom: 10 }}>
            <label className="col" style={{ gap: 4 }}>
              <span className="muted" style={{ fontSize: 12 }}>Целевой сектор</span>
              <select className="select" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                {Object.values(state.zones).map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="col" style={{ gap: 4 }}>
              <span className="muted" style={{ fontSize: 12 }}>Нация</span>
              <select className="select" value={nation} onChange={(e) => setNation(e.target.value as NationId)}>
                {nations.map((n) => (
                  <option key={n} value={n}>
                    {NATION_META[n].name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid-2" style={{ marginBottom: 10 }}>
            <button className={`btn sm ${mode === 'replace' ? 'primary' : ''}`} onClick={() => setMode('replace')}>
              Заменить стек нации
            </button>
            <button className={`btn sm ${mode === 'add' ? 'primary' : ''}`} onClick={() => setMode('add')}>
              Добавить к текущим
            </button>
          </div>

          {ALL_UNIT_TYPES.slice(0, 8).map((ut) => {
            const st = catalog[ut];
            const val = draft[ut] ?? 0;
            return (
              <div className="unit-row" key={ut}>
                <div className="unit-label">
                  <span className="unit-name">{st.label}</span>
                  <span className="unit-sub">{st.cost} IPC</span>
                </div>
                <div className="stepper">
                  <button className="step-btn" onClick={() => adjustDraft(ut, -1)}>-1</button>
                  <span className="step-val">{val}</span>
                  <button className="step-btn" onClick={() => adjustDraft(ut, 1)}>+1</button>
                  <button className="step-btn preset" onClick={() => adjustDraft(ut, 5)}>+5</button>
                </div>
              </div>
            );
          })}

          <label className="row" style={{ margin: '12px 0', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              style={{ width: 20, height: 20 }}
            />
            <span>Я проверил распознанные юниты и подтверждаю применение к карте</span>
          </label>

          <button
            className="btn good block"
            disabled={!confirmed}
            onClick={() => {
              onApplyPhotoDelta(zoneId, nation, draft, mode);
              setDraft(null);
              setConfirmed(false);
            }}
          >
            <Check size={16} /> Применить к сектору
          </button>
        </div>
      )}
    </div>
  );
};
