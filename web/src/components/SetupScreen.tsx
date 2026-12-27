import React, { useState } from 'react';
import { Camera, Lock, Play, RotateCcw, Shield, Users } from 'lucide-react';
import { getTurnOrder, NATION_META } from '../data/rulesets';
import { Language, nationName, t } from '../i18n';
import { GameState, NationId, RulesetId } from '../types/game';

interface Props {
  savedState: GameState;
  hasSavedProgress: boolean;
  onStartNew: (opts: {
    rulesetId: RulesetId;
    language: Language;
    playerNation: NationId;
    assistAllies: boolean;
    guidedStepMode: boolean;
    autoPhotoPrompt: boolean;
  }) => void;
  onResumeSaved: () => void;
}

export const SetupScreen: React.FC<Props> = ({
  savedState,
  hasSavedProgress,
  onStartNew,
  onResumeSaved,
}) => {
  const [lang, setLang] = useState<Language>(savedState.config?.language ?? 'en');
  const [rulesetId, setRulesetId] = useState<RulesetId>(savedState.rulesetId);
  const [playerNation, setPlayerNation] = useState<NationId>(savedState.config?.playerNation ?? 'ussr');
  const [assistAllies, setAssistAllies] = useState<boolean>(true);
  const [guidedStepMode, setGuidedStepMode] = useState<boolean>(true);
  const [autoPhotoPrompt, setAutoPhotoPrompt] = useState<boolean>(true);

  const nations = getTurnOrder(rulesetId);

  return (
    <div className="app-shell" style={{ paddingBottom: 24 }}>
      <header className="top-bar">
        <div className="top-row">
          <div className="top-title">
            <h1>Axis &amp; Allies Tactical Advisor</h1>
            <div className="top-sub">{t(lang, 'appSub')}</div>
          </div>
          <div className="row" style={{ gap: 4 }}>
            <button
              className={`btn sm ${lang === 'en' ? 'primary' : ''}`}
              style={{ minHeight: 32, padding: '0 8px' }}
              onClick={() => setLang('en')}
              title="English"
            >
              EN
            </button>
            <button
              className={`btn sm ${lang === 'ru' ? 'primary' : ''}`}
              style={{ minHeight: 32, padding: '0 8px' }}
              onClick={() => setLang('ru')}
              title="Русский"
            >
              RU
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {hasSavedProgress && (
          <div className="card emphasized">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div>
                <span className="card-title text-good">{t(lang, 'autosaveFound')}</span>
                <h2 className="headline" style={{ margin: '2px 0 0', fontSize: 18 }}>
                  {nationName(lang, savedState.activeNation)} · {t(lang, 'round')} {savedState.round}
                </h2>
                <div className="muted" style={{ fontSize: 12 }}>
                  {t(lang, 'recordedFrames')}: {savedState.recording?.length ?? 0} · {t(lang, 'deltas')}: {savedState.history.length}
                </div>
              </div>
              <span className="badge warn">{savedState.rulesetId}</span>
            </div>
            <button className="btn primary block" onClick={onResumeSaved}>
              <RotateCcw size={15} /> {t(lang, 'resumeSaved')}
            </button>
          </div>
        )}

        <div className="card">
          <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>
            {t(lang, 'step1Edition')}
          </span>
          <div className="segmented cols-3">
            <button
              className={`seg-btn ${rulesetId === '1941' ? 'active' : ''}`}
              onClick={() => {
                setRulesetId('1941');
                if (playerNation === 'italy') setPlayerNation('germany');
              }}
            >
              1941 (120)
            </button>
            <button
              className={`seg-btn ${rulesetId === '1942' ? 'active' : ''}`}
              onClick={() => {
                setRulesetId('1942');
                if (playerNation === 'italy') setPlayerNation('germany');
              }}
            >
              1942 (161)
            </button>
            <button
              className={`seg-btn ${rulesetId === 'anniversary' ? 'active' : ''}`}
              onClick={() => setRulesetId('anniversary')}
            >
              Anniv (6)
            </button>
          </div>
        </div>

        <div className="card">
          <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>
            {t(lang, 'step2Nation')}
          </span>
          <div className="grid-2">
            {nations.map((n) => {
              const meta = NATION_META[n];
              const selected = playerNation === n;
              return (
                <button
                  key={n}
                  onClick={() => setPlayerNation(n)}
                  className="btn"
                  style={{
                    justifyContent: 'flex-start',
                    background: selected ? 'var(--primary)' : 'var(--surface-low)',
                    color: selected ? '#fff' : 'var(--text)',
                    borderColor: selected ? 'var(--primary)' : 'var(--border)',
                  }}
                >
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 2,
                      background: meta.color,
                      border: '1px solid rgba(255,255,255,0.6)',
                    }}
                  />
                  <span>{nationName(lang, n)}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 10, opacity: 0.8 }}>
                    {meta.side === 'allies' ? 'Allies' : 'Axis'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="card col" style={{ gap: 10 }}>
          <span className="card-title">{t(lang, 'step3Mode')}</span>

          <label className="row-between" style={{ cursor: 'pointer' }}>
            <div className="row" style={{ gap: 8 }}>
              <Users size={16} className="text-good" />
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{t(lang, 'assistAllies')}</div>
                <div className="muted" style={{ fontSize: 11 }}>{t(lang, 'assistAlliesSub')}</div>
              </div>
            </div>
            <input type="checkbox" checked={assistAllies} onChange={(e) => setAssistAllies(e.target.checked)} style={{ width: 20, height: 20 }} />
          </label>

          <label className="row-between divider" style={{ cursor: 'pointer' }}>
            <div className="row" style={{ gap: 8 }}>
              <Lock size={16} className="text-good" />
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{t(lang, 'guidedMode')}</div>
                <div className="muted" style={{ fontSize: 11 }}>{t(lang, 'guidedModeSub')}</div>
              </div>
            </div>
            <input type="checkbox" checked={guidedStepMode} onChange={(e) => setGuidedStepMode(e.target.checked)} style={{ width: 20, height: 20 }} />
          </label>

          <label className="row-between divider" style={{ cursor: 'pointer' }}>
            <div className="row" style={{ gap: 8 }}>
              <Camera size={16} className="text-good" />
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{t(lang, 'photoPrompt')}</div>
                <div className="muted" style={{ fontSize: 11 }}>{t(lang, 'photoPromptSub')}</div>
              </div>
            </div>
            <input type="checkbox" checked={autoPhotoPrompt} onChange={(e) => setAutoPhotoPrompt(e.target.checked)} style={{ width: 20, height: 20 }} />
          </label>
        </div>

        <button
          className="btn primary block"
          style={{ minHeight: 50, fontSize: 15 }}
          onClick={() =>
            onStartNew({
              rulesetId,
              language: lang,
              playerNation,
              assistAllies,
              guidedStepMode,
              autoPhotoPrompt,
            })
          }
        >
          <Play size={17} /> {t(lang, 'startNewMatch')} ({NATION_META[playerNation].short})
        </button>

        <div className="muted" style={{ fontSize: 11, textAlign: 'center' }}>
          <Shield size={12} style={{ verticalAlign: -2 }} /> {t(lang, 'crashRecoveryNote')}
        </div>
      </main>
    </div>
  );
};
