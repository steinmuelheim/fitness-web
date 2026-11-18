import { useEffect, useState } from 'react'
import { requestPersistentStorage, type PersistenceStatus } from './persistentStorage'
import './pwa.css'

const TEXT: Record<PersistenceStatus, string> = {
  granted: 'Persistenter Speicher: aktiv',
  denied: 'Persistenter Speicher: nicht gewährt — exportiere regelmäßig',
  unsupported: 'Persistenter Speicher: nicht unterstützt',
}

/** Default status = the memoised startup request (single source of truth): it updates when that request resolves. */
export function StorageStatus({ getStatus = () => requestPersistentStorage() }: { getStatus?: () => Promise<PersistenceStatus> }) {
  const [status, setStatus] = useState<PersistenceStatus | null>(null)
  useEffect(() => {
    let alive = true
    getStatus().then((s) => { if (alive) setStatus(s) }, () => { if (alive) setStatus('unsupported') })
    return () => { alive = false }
  }, [])
  return (
    <div className="storage-box">
      <p className="storage-status" data-testid="storage_status">{status ? TEXT[status] : 'Persistenter Speicher: wird geprüft …'}</p>
      <p className="storage-hint" data-testid="storage_hint">
        Auf dem iPhone: App zum Home-Bildschirm hinzufügen, sonst kann Safari Daten nach einigen Wochen ohne Nutzung löschen. Exportiere deine Daten regelmäßig.
      </p>
    </div>
  )
}
