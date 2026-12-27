import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Download, Film, History, RotateCcw, Settings, Upload } from 'lucide-react';
import { NATION_META } from '../data/rulesets';
import { Language, t } from '../i18n';
import { GameState, RulesetId } from '../types/game';

interface Props {
  state: GameState;
  onSwitchRuleset: (id: RulesetId) => void;
  onImportJson: (raw: string) => { ok: boolean; error?: string };
  onRestoreKeyframe: (keyframeId: string) => void;
  onOpenSetup: () => void;
  onChangeLanguage: (lang: Language) => void;
}

export const HistoryTab: React.FC<Props> = ({
  state,
  onSwitchRuleset,
  onImportJson,
  onRestoreKeyframe,
  onOpenSetup,
  onChangeLanguage,
}) => {
  const lang: Language = state.config?.language ?? 'en';
  const [importText, setImportText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [replayIdx, setReplayIdx] = useState<number>(Math.max(0, state.recording.length - 1));

  const recording = state.recording ?? [];
  const safeIdx = Math.min(replayIdx, Math.max(0, recording.length - 1));
  const currentKf = recording[safeIdx];

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `axis-allies-${state.rulesetId}-r${state.round}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg(lang === 'ru' ? 'JSON партии скачан.' : 'Match JSON downloaded (compatible with Google Colab worker).');
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
      setMsg(lang === 'ru' ? 'JSON скопирован.' : 'Match JSON copied to clipboard.');
    } catch {
      setMsg(lang === 'ru' ? 'Используйте кнопку Скачать JSON.' : 'Use Download JSON button.');
    }
  };

  return (
    <div className="col">
      <div className="card emphasized">
        <div className="card-header">
          <h2 className="card-title text-good">
            <Film size={14} style={{ verticalAlign: -2 }} /> {t(lang, 'matchRecording')} ({recording.length})
          </h2>
          <button className="btn sm" onClick={onOpenSetup}>
            <Settings size={13} /> {t(lang, 'newMatch')}
          </button>
        </div>

        {recording.length === 0 ? (
          <div className="muted" style={{ fontSize: 13 }}>{t(lang, 'recordingEmpty')}</div>
        ) : (
          <div className="col" style={{ gap: 8 }}>
            <div className="stat-box">
              <div className="row-between">
                <strong style={{ fontSize: 13 }}>
                  {t(lang, 'frame')} {safeIdx + 1} / {recording.length} · R{currentKf.round} ({NATION_META[currentKf.nation].short})
                </strong>
                <span className="muted mono" style={{ fontSize: 11 }}>
                  {new Date(currentKf.timestamp).toLocaleTimeString()}
                </span>
              </div>
              <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{currentKf.label}</div>
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(0, recording.length - 1)}
              value={safeIdx}
              onChange={(e) => setReplayIdx(Number(e.target.value))}
              style={{ width: '100%' }}
            />

            <div className="row-between">
              <button className="btn sm" disabled={safeIdx <= 0} onClick={() => setReplayIdx((i) => Math.max(0, i - 1))}>
                <ChevronLeft size={15} /> {t(lang, 'back')}
              </button>
              <button
                className="btn sm primary"
                onClick={() => {
                  onRestoreKeyframe(currentKf.id);
                  setMsg(`Restored frame #${safeIdx + 1}: ${currentKf.label}`);
                }}
              >
                <RotateCcw size={13} /> {t(lang, 'restorePoint')}
              </button>
              <button
                className="btn sm"
                disabled={safeIdx >= recording.length - 1}
                onClick={() => setReplayIdx((i) => Math.min(recording.length - 1, i + 1))}
              >
                {t(lang, 'forward')} <ChevronRight size={15} />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>Language / Язык</span>
        <div className="segmented cols-2">
          <button className={`seg-btn ${lang === 'en' ? 'active' : ''}`} onClick={() => onChangeLanguage('en')}>
            English (Default)
          </button>
          <button className={`seg-btn ${lang === 'ru' ? 'active' : ''}`} onClick={() => onChangeLanguage('ru')}>
            Русский
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <History size={14} style={{ verticalAlign: -2 }} /> {t(lang, 'deltaHistory')} ({state.history.length})
          </h2>
        </div>
        {state.history.length === 0 ? (
          <div className="muted" style={{ fontSize: 13 }}>{t(lang, 'noChangesYet')}</div>
        ) : (
          <div className="col" style={{ gap: 6 }}>
            {state.history.slice(0, 15).map((h) => (
              <div key={h.id} style={{ fontSize: 13, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                <span className="badge mono" style={{ marginRight: 6 }}>R{h.round}</span>
                <span>{h.summary}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>{t(lang, 'mapAndRules')}</span>
        <div className="segmented cols-3">
          <button className={`seg-btn ${state.rulesetId === '1941' ? 'active' : ''}`} onClick={() => onSwitchRuleset('1941')}>
            1941 (120)
          </button>
          <button className={`seg-btn ${state.rulesetId === '1942' ? 'active' : ''}`} onClick={() => onSwitchRuleset('1942')}>
            1942 (161)
          </button>
          <button className={`seg-btn ${state.rulesetId === 'anniversary' ? 'active' : ''}`} onClick={() => onSwitchRuleset('anniversary')}>
            Anniversary
          </button>
        </div>
      </div>

      <div className="card">
        <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>{t(lang, 'jsonBackup')}</span>
        <div className="grid-2" style={{ marginBottom: 10 }}>
          <button className="btn" onClick={downloadJson}>
            <Download size={14} /> {t(lang, 'downloadJson')}
          </button>
          <button className="btn" onClick={copyJson}>
            <Copy size={14} /> {t(lang, 'copyJson')}
          </button>
        </div>
        <textarea
          className="input mono"
          rows={4}
          placeholder="Paste GameState JSON (state.schema.json)..."
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          style={{ fontSize: 12 }}
        />
        <button
          className="btn primary block"
          style={{ marginTop: 8 }}
          disabled={!importText.trim()}
          onClick={() => {
            const res = onImportJson(importText);
            setMsg(res.ok ? 'State imported.' : res.error ?? 'Import error');
            if (res.ok) setImportText('');
          }}
        >
          <Upload size={14} /> {t(lang, 'importJson')}
        </button>
        {msg && (
          <div className="badge good" style={{ marginTop: 8, width: '100%', padding: 8 }}>
            {msg}
          </div>
        )}
      </div>
    </div>
  );
};
