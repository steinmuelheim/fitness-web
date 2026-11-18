import { useEffect, useRef, useState } from 'react'
import { useRepo } from '../app/RepoContext'
import { registerServiceWorker, type RegisterFn, type UpdateSw } from './registerSw'
import './pwa.css'

const OFFLINE_KEY = 'offlineReadyShown'

/**
 * Mounted once in AppRoot. Shows "new version available" (reloads ONLY on tap) and, once after the first install,
 * "works offline now". The live region exists permanently so screen readers announce the content that appears in it.
 */
export function UpdateBanner({ register = registerServiceWorker }: { register?: RegisterFn }) {
  const repo = useRepo()
  const [needRefresh, setNeedRefresh] = useState(false)
  const [offlineReady, setOfflineReady] = useState(false)
  const updater = useRef<UpdateSw | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    try {
      updater.current = register({
        onNeedRefresh: () => setNeedRefresh(true),
        onOfflineReady: () => {
          void (async () => {
            let shown = false
            try { shown = (await repo.getMeta(OFFLINE_KEY)) !== null } catch { /* show it once more rather than never */ }
            if (shown) return
            setOfflineReady(true)
            try { await repo.setMeta(OFFLINE_KEY, '1') } catch { /* hint may repeat; harmless */ }
          })()
        },
      })
    } catch {
      updater.current = null
    }
  }, [register, repo])

  return (
    <div className="pwa-region" aria-live="polite" data-testid="pwa_live_region">
      {needRefresh && (
        <div className="pwa-banner" data-testid="update_banner">
          <span className="pwa-text">Neue Version verfügbar – neu laden</span>
          <button type="button" className="pwa-btn" data-testid="btn_update_reload"
            onClick={() => { void updater.current?.(true) }}>Jetzt neu laden</button>
        </div>
      )}
      {offlineReady && (
        <div className="pwa-banner" data-testid="offline_ready">
          <span className="pwa-text">Die App funktioniert jetzt auch offline.</span>
          <button type="button" className="pwa-btn" data-testid="btn_offline_dismiss" aria-label="Hinweis schließen"
            onClick={() => setOfflineReady(false)}>OK</button>
        </div>
      )}
    </div>
  )
}
