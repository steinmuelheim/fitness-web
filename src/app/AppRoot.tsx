import { useEffect, useRef, useState } from 'react';
import { HashRouter } from 'react-router-dom';
import '../ui/theme.css';
import { useRepo } from './RepoContext';
import { AppRoutes } from './routes';
import { requestPersistentStorage, type StorageLike } from '../pwa/persistentStorage';
import { UpdateBanner } from '../pwa/UpdateBanner';

export default function AppRoot({ storage }: { storage?: StorageLike } = {}) {
  const repo = useRepo();
  const [seedFailed, setSeedFailed] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    // Single call site: ask the browser to keep our data (fire-and-forget; never throws, no repeated prompts).
    void requestPersistentStorage(storage).catch(() => {});
    void (async () => {
      try {
        await repo.seedIfEmpty();
      } catch {
        setSeedFailed(true); // never crash; app stays usable
      }
    })();
  }, [repo]);

  return (
    <div className="app-root" data-testid="app-root">
      <UpdateBanner />
      {seedFailed && <p className="app-notice" role="status">Startübungen konnten nicht angelegt werden</p>}
      <div className="app-content">
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </div>
    </div>
  );
}
