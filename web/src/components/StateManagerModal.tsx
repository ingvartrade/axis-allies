import React, { useState } from 'react';
import { Copy, Download, Upload, X } from 'lucide-react';
import { GameState, RulesetId } from '../types/game';

interface Props {
  state: GameState;
  onClose: () => void;
  onSwitchRuleset: (id: RulesetId) => void;
  onImportJson: (raw: string) => { ok: boolean; error?: string };
}

export const StateManagerModal: React.FC<Props> = ({ state, onClose, onSwitchRuleset, onImportJson }) => {
  const [importText, setImportText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `axis-allies-${state.rulesetId}-r${state.round}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg('JSON-файл состояния скачан (совместим с Google Colab worker).');
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
      setMsg('Состояние скопировано в буфер обмена.');
    } catch {
      setMsg('Не удалось скопировать — используйте скачивание файла.');
    }
  };

  const handleImport = () => {
    const res = onImportJson(importText);
    if (res.ok) {
      setMsg('Состояние успешно импортировано!');
      setImportText('');
    } else {
      setMsg(res.error ?? 'Ошибка импорта');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h2 style={{ margin: 0, fontSize: 17 }}>Партия, правила и JSON</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <X size={18} />
          </button>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 8 }}>Редакция правил (Ruleset)</div>
          <div className="grid-2">
            <button
              className={`btn ${state.rulesetId === '1942' ? 'primary' : ''}`}
              onClick={() => onSwitchRuleset('1942')}
            >
              1942 Edition
            </button>
            <button
              className={`btn ${state.rulesetId === 'anniversary' ? 'primary' : ''}`}
              onClick={() => onSwitchRuleset('anniversary')}
            >
              Anniversary Edition
            </button>
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            Переключение редакции создаёт стартовую раскладку выбранной версии (включая Италию и цены юнитов).
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 8 }}>Экспорт (Бэкап / Google Colab)</div>
          <div className="grid-2">
            <button className="btn" onClick={downloadJson}>
              <Download size={15} /> Скачать JSON
            </button>
            <button className="btn" onClick={copyJson}>
              <Copy size={15} /> Копировать
            </button>
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 8 }}>Импорт состояния JSON</div>
          <textarea
            className="input"
            rows={5}
            placeholder='Вставьте JSON состояния (state.schema.json)...'
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            style={{ fontFamily: 'monospace', fontSize: 12 }}
          />
          <button className="btn primary block" style={{ marginTop: 8 }} onClick={handleImport} disabled={!importText.trim()}>
            <Upload size={15} /> Загрузить JSON
          </button>
        </div>

        {msg && <div className="badge good" style={{ padding: 10, borderRadius: 10 }}>{msg}</div>}
      </div>
    </div>
  );
};
