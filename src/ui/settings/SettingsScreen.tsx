import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { GROUP_META, MUSCLE_GROUPS, SECTION_LABEL, type Section } from '../../domain/model';
import { Banner } from '../workout/parts';
import { useState } from 'react';
import { StorageStatus } from '../../pwa/StorageStatus';
import { DataSection } from './DataSection';
import { SyncSection, type SyncSectionProps } from './SyncSection';
import { Stepper } from './Stepper';
import { GOAL_BOUNDS, MIN_SETS_BOUNDS, PAUSE_BOUNDS, REST_DAYS_BOUNDS, useSettingsScreen } from './useSettings';
import './settings.css';

const SECTIONS: Section[] = ['PUSH', 'PULL', 'LEGS_CORE'];

export default function SettingsScreen({ gatewayFactory }: { gatewayFactory?: SyncSectionProps['gatewayFactory'] } = {}) {
  const { popIfCurrent, go } = useGuardedNavigate();
  const s = useSettingsScreen();
  // import/export and sync exclude each other
  const [dataBusy, setDataBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  return (
    <main className="settings">
      <header className="settings-header">
        <button type="button" className="settings-back" data-testid="btn_back" onClick={() => popIfCurrent(ROUTES.settings)}>‹ Zurück</button>
        <h1>Einstellungen</h1>
      </header>
      {s.loadError && <Banner tone="error" testId="settings_error">Einstellungen konnten nicht geladen werden.</Banner>}
      {s.saveFailed && <Banner tone="error" testId="save_error">Speichern fehlgeschlagen. Bitte erneut versuchen.</Banner>}
      {s.settings === null ? (
        !s.loadError && <p className="settings-empty">Lädt …</p>
      ) : (
        <>
          {SECTIONS.map(section => (
            <section key={section} className="settings-section" aria-labelledby={`h_${section}`}>
              <h2 id={`h_${section}`}>{SECTION_LABEL[section]}</h2>
              {MUSCLE_GROUPS.filter(g => GROUP_META[g].section === section).map(g => {
                const label = GROUP_META[g].label;
                const gs = s.settings!.groups[g];
                return (
                  <div key={g} className="settings-group" role="group" aria-label={label}>
                    <h3>{label}</h3>
                    <div className="settings-row">
                      <span>Wochenziel</span>
                      <Stepper testId={`goal_${g}`} label={`Wochenziel ${label}`} value={gs.goalPerWeek} {...GOAL_BOUNDS} onDelta={d => s.changeGoal(g, d)} />
                    </div>
                    <div className="settings-row">
                      <span>Mindestpause (Tage)</span>
                      <Stepper testId={`pause_${g}`} label={`Mindestpause ${label}`} value={gs.minPauseDays} {...PAUSE_BOUNDS} onDelta={d => s.changePause(g, d)} />
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
          <section className="settings-section" aria-labelledby="h_global">
            <h2 id="h_global">Allgemein</h2>
            <div className="settings-row">
              <span>Mindestsätze pro Gruppe und Tag</span>
              <Stepper testId="minsets" label="Mindestsätze pro Gruppe und Tag" value={s.settings.minSetsPerDay} {...MIN_SETS_BOUNDS} onDelta={s.changeMinSets} />
            </div>
            <div className="settings-row">
              <span>Mindest-Ruhetage pro Woche</span>
              <Stepper testId="rest" label="Mindest-Ruhetage pro Woche" value={s.settings.minRestDaysPerWeek} {...REST_DAYS_BOUNDS} onDelta={s.changeRestDays} />
            </div>
          </section>
          <section className="settings-section" aria-labelledby="h_exercises">
            <h2 id="h_exercises">Übungen</h2>
            <button type="button" className="settings-entry" data-testid="btn_exercises" onClick={() => go(ROUTES.exerciseManager)}>Übungen verwalten</button>
          </section>
          <section className="settings-section" data-testid="section_data" aria-labelledby="h_data">
            <h2 id="h_data">Daten sichern</h2>
            <StorageStatus />
            <DataSection externalBusy={syncBusy} onBusyChange={setDataBusy} />
          </section>
          <section className="settings-section" data-testid="section_sync" aria-labelledby="h_sync">
            <h2 id="h_sync">Synchronisation</h2>
            <SyncSection gatewayFactory={gatewayFactory} externalBusy={dataBusy} onBusyChange={setSyncBusy} />
          </section>
        </>
      )}
    </main>
  );
}
