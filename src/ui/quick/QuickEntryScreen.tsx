import { useParams } from 'react-router-dom';
import {
  GROUP_META, MUSCLE_GROUPS, SECTION_LABEL, type Section,
} from '../../domain/model';
import { Banner } from '../workout/parts';
import { canSave, NOTE_MAX_LENGTH } from './quickEntry';
import { useQuickEntry } from './useQuickEntry';
import './quick.css';

const SECTIONS: Section[] = ['PUSH', 'PULL', 'LEGS_CORE'];

export interface QuickEntryScreenProps {
  now?: () => Date;
  newId?: () => string;
}

export default function QuickEntryScreen({ now, newId }: QuickEntryScreenProps = {}) {
  const { id } = useParams<{ id: string }>();
  const { state, controller, save, cancel } = useQuickEntry({ editId: id, now, newId });
  const ready = controller !== null;

  return (
    <main className="quick">
      <h1>{id === undefined ? 'Training als erledigt eintragen' : 'Eintrag bearbeiten'}</h1>
      {state.notFound && <Banner tone="error" testId="quick_not_found">Eintrag nicht gefunden</Banner>}
      {state.conflict && (
        <Banner tone="error" testId="quick_conflict">Dieser Eintrag wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.</Banner>
      )}
      {state.saveError && <Banner tone="error" testId="quick_save_error">Speichern fehlgeschlagen. Bitte erneut versuchen.</Banner>}
      <form className="quick-form" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label className="field">Datum
          <input type="date" data-testid="quick_date" value={state.loaded ? state.date : ''} max={state.maxDate}
            disabled={!ready || !state.loaded || state.notFound}
            onChange={e => controller?.setDate(e.target.value)} />
        </label>
        {SECTIONS.map(section => (
          <section key={section} aria-label={SECTION_LABEL[section]} className="quick-section">
            <h2>{SECTION_LABEL[section]}</h2>
            <div className="quick-chips">
              {MUSCLE_GROUPS.filter(g => GROUP_META[g].section === section).map(g => {
                const on = state.groups.includes(g);
                return (
                  <button key={g} type="button" className={`quick-chip${on ? ' on' : ''}`} data-testid={`chip_${g}`}
                    aria-pressed={on} disabled={!state.loaded || state.notFound} onClick={() => controller?.toggle(g)}>
                    {GROUP_META[g].label}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        <label className="field">Name oder Notiz
          <input type="text" data-testid="quick_note" value={state.note} placeholder="Name oder Notiz, z. B. YouTube Beinprogramm"
            autoComplete="off" maxLength={NOTE_MAX_LENGTH} disabled={!state.loaded || state.notFound || state.conflict}
            onChange={e => controller?.setNote(e.target.value)} />
        </label>
        <div className="quick-actions">
          <button type="button" data-testid="btn_quick_cancel" onClick={cancel}>Abbrechen</button>
          <button type="submit" className="primary" data-testid="btn_quick_save" disabled={!ready || !canSave(state)}>Speichern</button>
        </div>
      </form>
    </main>
  );
}
