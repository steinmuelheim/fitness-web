import { useEffect, useRef, useState } from 'react';
import { HashRouter } from 'react-router-dom';
import '../ui/theme.css';
import { useRepo } from './RepoContext';
import { AppRoutes } from './routes';

export default function AppRoot() {
  const repo = useRepo();
  const [seedFailed, setSeedFailed] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    // TODO(Task 18): request persistent storage here (navigator.storage.persist()) - single call site.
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
      {seedFailed && <p className="app-notice" role="status">Startübungen konnten nicht angelegt werden</p>}
      <div className="app-content">
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </div>
    </div>
  );
}
