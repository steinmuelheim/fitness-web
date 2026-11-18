import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { useRepo } from '../../app/RepoContext';
import { Modal } from '../workout/dialogs';
import { Banner } from '../workout/parts';
import {
  buildExport, downloadTextFile, ImportController,
  type ImportOptions,
} from './importExport';

export interface DataSectionProps {
  now?: () => Date;
  readFile?: ImportOptions['readFile'];
  /** Triggers the download; default: Blob + object URL + temporary `<a download>`. */
  saveFile?: (name: string, text: string) => void | Promise<void>;
  /** Share seam; default: `navigator.share` with a File when `navigator.canShare({files})` allows it. */
  shareFile?: (name: string, text: string) => Promise<void>;
  /** Whether to offer "Teilen"; default: detected from the browser. */
  canShare?: boolean;
  /** True while a sync runs: all buttons are disabled. */
  externalBusy?: boolean;
  /** Reports whether an import/export operation is in progress. */
  onBusyChange?: (busy: boolean) => void;
}

function browserCanShare(): boolean {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
    return navigator.canShare({ files: [new File(['{}'], 'fitness-export.json', { type: 'application/json' })] });
  } catch { return false; }
}

async function browserShare(name: string, text: string): Promise<void> {
  await navigator.share({ files: [new File([text], name, { type: 'application/json' })], title: name });
}

type ExportStatus = { kind: 'ok'; text: string } | { kind: 'error'; text: string } | null;

export function DataSection({ now, readFile, saveFile, shareFile, canShare, externalBusy = false, onBusyChange }: DataSectionProps) {
  const repo = useRepo();
  const [ctrl] = useState(() => new ImportController(repo, { now, readFile }));
  const view = useSyncExternalStore(ctrl.subscribe, ctrl.getView);
  const { state, busy } = view;
  const [exportStatus, setExportStatus] = useState<ExportStatus>(null);
  const exporting = useRef(false);
  const [exportBusy, setExportBusy] = useState(false);
  const blocked = externalBusy || exportBusy;
  const busyCb = useRef(onBusyChange);
  busyCb.current = onBusyChange;
  const anyBusy = busy || exportBusy || state.kind === 'planned' || state.kind === 'confirmReplace';
  useEffect(() => {
    busyCb.current?.(anyBusy);
    return () => { if (anyBusy) busyCb.current?.(false); };
  }, [anyBusy]);
  const mounted = useRef(true);
  const externalBusyRef = useRef(externalBusy);
  externalBusyRef.current = externalBusy;
  const fileInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const shareAvailable = useState(() => canShare ?? browserCanShare())[0];

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // a dialog that closes without a result hands focus back to the button that opened the flow
  const dialogOpen = state.kind === 'planned' || state.kind === 'confirmReplace';
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !dialogOpen) importButton.current?.focus();
    wasOpen.current = dialogOpen;
  }, [dialogOpen]);

  const runExport = async (mode: 'download' | 'share') => {
    if (exporting.current || externalBusyRef.current) return;
    exporting.current = true;
    setExportBusy(true);
    try {
      const built = await buildExport(repo, now);
      if (mode === 'download') await (saveFile ?? downloadTextFile)(built.filename, built.json);
      else await (shareFile ?? browserShare)(built.filename, built.json);
      if (mounted.current) {
        setExportStatus({ kind: 'ok', text: `Exportiert: ${built.counts.exercises} Übungen, ${built.counts.workouts} Trainings${built.runningWorkoutExcluded ? ' (laufendes Training nicht enthalten)' : ''}` });
      }
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return; // share sheet dismissed by the user
      const msg = e instanceof Error && e.message ? e.message : String(e);
      if (mounted.current) setExportStatus({ kind: 'error', text: `${mode === 'share' ? 'Teilen' : 'Export'} fehlgeschlagen: ${msg}` });
    } finally {
      exporting.current = false;
      if (mounted.current) setExportBusy(false);
    }
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = ''; // the same file can be chosen again
    if (file) void ctrl.startFromFile(file);
  };

  return (
    <>
      <div className="data-actions">
        <button type="button" className="data-btn" data-testid="btn_export" disabled={blocked} onClick={() => void runExport('download')}>Daten exportieren</button>
        {shareAvailable && (
          <button type="button" className="data-btn" data-testid="btn_share" disabled={blocked} onClick={() => void runExport('share')}>Teilen</button>
        )}
        <button type="button" className="data-btn" data-testid="btn_import" ref={importButton} disabled={busy || blocked}
          onClick={() => fileInput.current?.click()}>Daten importieren</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden tabIndex={-1}
          data-testid="import_file_input" aria-label="Exportdatei auswählen" onChange={onFile} />
      </div>
      {exportStatus?.kind === 'ok' && <p className="data-result" role="status" data-testid="export_result">{exportStatus.text}</p>}
      {exportStatus?.kind === 'error' && <Banner tone="error" testId="export_error">{exportStatus.text}</Banner>}
      {state.kind === 'done' && <p className="data-result" role="status" data-testid="import_result">{state.summary}</p>}
      {state.kind === 'error' && <Banner tone="error" testId="import_error">{state.message}</Banner>}

      {state.kind === 'planned' && (
        <Modal title="Daten importieren" onClose={() => ctrl.cancel()} testId="import_dialog">
          <p className="modal-text" data-testid="import_plan_text">
            {state.plan.newExercises} neue Übungen, {state.plan.newWorkouts} neue Trainings, {state.plan.conflictingIds} Konflikte (vorhandene bleiben bei Konflikt erhalten)
          </p>
          {state.dropped > 0 && (
            <p className="modal-text" data-testid="import_dropped_text">{state.dropped} doppelte Einträge in der Datei wurden ignoriert</p>
          )}
          <div className="modal-actions data-dialog-actions">
            <button type="button" className="primary" data-autofocus data-testid="btn_import_merge" disabled={busy} onClick={() => void ctrl.chooseMerge()}>Zusammenführen</button>
            <button type="button" className="danger" data-testid="btn_import_replace" disabled={busy} onClick={() => void ctrl.requestReplace()}>Alles ersetzen</button>
            <button type="button" data-testid="btn_import_cancel" disabled={busy} onClick={() => ctrl.cancel()}>Abbrechen</button>
          </div>
        </Modal>
      )}

      {state.kind === 'confirmReplace' && (
        <Modal title="Alles ersetzen?" onClose={() => ctrl.backToPlan()} testId="import_replace_dialog">
          <p className="modal-text" data-testid="import_replace_text">
            Aktuelle Daten werden überschrieben: {state.replace.removeExercises} Übungen und {state.replace.removeWorkouts} Trainings werden entfernt,{' '}
            {state.replace.addExercises} Übungen und {state.replace.addWorkouts} Trainings werden hinzugefügt. Beim nächsten Abgleich können Daten aus GitHub
            wieder hinzukommen; Löschungen werden mit GitHub abgeglichen.
            {state.runningWorkoutExists && ' Ein laufendes Training bleibt erhalten.'}
          </p>
          {state.changed && (
            <p className="modal-text" role="status" data-testid="import_replace_changed">Die Daten haben sich geändert. Bitte Zahlen prüfen und erneut bestätigen.</p>
          )}
          <div className="modal-actions data-dialog-actions">
            <button type="button" data-autofocus data-testid="btn_import_replace_cancel" disabled={busy} onClick={() => ctrl.backToPlan()}>Abbrechen</button>
            <button type="button" className="danger" data-testid="btn_import_replace_confirm" disabled={busy} onClick={() => void ctrl.confirmReplace()}>Alles ersetzen</button>
          </div>
        </Modal>
      )}
    </>
  );
}
