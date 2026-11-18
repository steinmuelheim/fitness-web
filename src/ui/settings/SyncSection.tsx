import { useId, type ReactNode } from 'react';
import { ConfirmDialog } from '../workout/dialogs';
import { Banner } from '../workout/parts';
import { formatLocal, useSync, type GatewayFactory, type SyncField } from './useSync';
import './sync-section.css';

export interface SyncSectionProps {
  /** Seam for tests; default: the real GitHub gateway. */
  gatewayFactory?: GatewayFactory;
  /** True while a data import/export runs: sync is blocked meanwhile. */
  externalBusy?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

export function SyncSection({ gatewayFactory, externalBusy, onBusyChange }: SyncSectionProps) {
  const s = useSync({ gatewayFactory, externalBusy, onBusyChange });
  const uid = useId();
  const running = s.op === 'sync';

  const field = (key: SyncField, testId: string, label: string, extra: Record<string, unknown> = {}): ReactNode => {
    const err = s.errors[key];
    const errId = `${uid}-${key}-err`;
    return (
      <div className="sync-field">
        <label>
          <span className="sync-label">{label}</span>
          <input
            data-testid={testId} value={s.form[key]} onChange={e => s.set(key, e.target.value)}
            aria-invalid={err ? true : undefined} aria-describedby={err ? errId : undefined}
            autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={!s.loaded} {...extra}
          />
        </label>
        {err && <p className="field-error" role="alert" id={errId} data-testid={`${testId}_error`}>{err}</p>}
      </div>
    );
  };

  return (
    <div className="sync">
      <details className="sync-help" data-testid="sync_help">
        <summary>So richtest du den Abgleich ein</summary>
        <ol>
          <li>In GitHub ein PRIVATES Repository anlegen (mit README, damit der Branch existiert).</li>
          <li>Unter Settings → Developer settings → Fine-grained tokens einen Token erzeugen, nur für dieses Repository, Berechtigung „Contents: Read and write“.</li>
          <li>Repository (besitzer/name) und Token hier eintragen, speichern, „Verbindung testen“.</li>
        </ol>
        <p>Deine Trainingsdaten liegen dann in deinem privaten GitHub-Repository. Der Token bleibt nur auf diesem Gerät gespeichert.</p>
      </details>

      <div className="sync-form">
        {field('repo', 'sync_repo', 'Repository', { placeholder: 'besitzer/name', inputMode: 'url' })}
        {field('path', 'sync_path', 'Pfad')}
        {field('branch', 'sync_branch', 'Branch')}
        {field('device', 'sync_device', 'Gerätename')}
        <div className="sync-field">
          <label>
            <span className="sync-label">Token</span>
            <input
              type="password" name="gh_access_token" data-testid="sync_token" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" value={s.form.token} onChange={e => s.set('token', e.target.value)}
              autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={!s.loaded}
              placeholder={s.hasToken ? 'Neuen Token einfügen, um ihn zu ersetzen' : 'Token einfügen'}
              aria-invalid={s.errors.token ? true : undefined} aria-describedby={s.errors.token ? `${uid}-token-err` : undefined}
            />
          </label>
          {s.errors.token && <p className="field-error" role="alert" id={`${uid}-token-err`} data-testid="sync_token_error">{s.errors.token}</p>}
          {s.hasToken && <p className="sync-token-status" data-testid="sync_token_status">Token gespeichert ✓</p>}
        </div>
        <div className="sync-actions">
          <button type="button" className="sync-btn" data-testid="btn_sync_save" disabled={s.disabled || !s.loaded} onClick={() => void s.save()}>Speichern</button>
          <button type="button" className="sync-btn" data-testid="btn_sync_test" disabled={s.disabled || !s.canSync} onClick={() => void s.test()}>Verbindung testen</button>
          <button type="button" className="sync-btn" data-testid="btn_clear_token" disabled={s.disabled || !s.hasToken} onClick={s.askClear}>Token löschen</button>
        </div>
      </div>

      <div className="sync-actions">
        <button type="button" className="sync-btn sync-primary" data-testid="btn_sync" disabled={s.disabled || !s.canSync} onClick={() => void s.sync()}>
          {running ? 'Synchronisiere …' : 'Synchronisieren'}
        </button>
      </div>
      {s.loaded && !s.canSync && <p className="field-hint" data-testid="sync_hint">Bitte zuerst Repository und Token speichern.</p>}

      <div aria-live="polite" className="sync-live">
        <p className="sync-status" data-testid="sync_status">
          {s.lastSync ? `Letzter Abgleich: ${formatLocal(s.lastSync)}` : 'Noch nie abgeglichen'}
        </p>
        {s.message?.kind === 'ok' && (
          <p className="data-result" data-testid={s.message.id === 'sync' ? 'sync_result' : s.message.id === 'test' ? 'sync_test_ok' : 'sync_info'}>{s.message.text}</p>
        )}
      </div>
      {s.message?.kind === 'error' && <Banner tone="error" testId="sync_error">{s.message.text}</Banner>}

      {s.confirmClear && (
        <ConfirmDialog
          title="Token löschen?" message="Der gespeicherte Token wird von diesem Gerät entfernt. Der Abgleich ist danach deaktiviert, bis du einen neuen Token speicherst."
          confirmLabel="Token löschen" onConfirm={() => void s.clearToken()} onCancel={s.cancelClear}
          confirmTestId="btn_clear_token_confirm" cancelTestId="btn_clear_token_cancel"
        />
      )}
    </div>
  );
}
