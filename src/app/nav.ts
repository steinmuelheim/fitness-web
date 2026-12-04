import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export const ROUTES = {
  home: '/',
  workout: '/training',
  quickNew: '/schnell',
  quickEdit: (id: string) => '/schnell/' + id,
  workouts: '/trainings',
  workoutDetail: (id: string) => '/trainings/' + id,
  exerciseHistory: (id: string) => '/verlauf/' + id,
  settings: '/einstellungen',
  exerciseManager: '/uebungen',
} as const;

/**
 * False when the browser history says we are on the first in-app entry (deep link / reload), so going
 * back would leave the app. Routers without window history (MemoryRouter: state is null) are unknown -> true.
 */
function hasBackEntry(): boolean {
  const st = window.history.state as { idx?: number } | null;
  if (st === null || typeof st !== 'object') return true;
  return typeof st.idx === 'number' && st.idx > 0;
}

/** Double-tap-safe navigation helpers. */
export function useGuardedNavigate() {
  const navigate = useNavigate();
  const { pathname, key } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const pendingGo = useRef<string | null>(null);
  const pendingPop = useRef(false);

  // A committed location change (any new location key, even same path) settles any pending navigation.
  useEffect(() => {
    pendingGo.current = null;
    pendingPop.current = false;
  }, [key]);

  /** `replace: true` swaps the current history entry (Back does not return to the screen being left). */
  const go = useCallback((path: string, opts?: { replace?: boolean }) => {
    if (pendingGo.current === path || pathRef.current === path) return;
    pendingGo.current = path;
    navigate(path, opts?.replace ? { replace: true } : undefined);
  }, [navigate]);

  const popIfCurrent = useCallback((path: string) => {
    if (pathRef.current !== path || pendingPop.current) return;
    pendingPop.current = true;
    if (!hasBackEntry()) navigate(ROUTES.home, { replace: true });
    else navigate(-1);
  }, [navigate]);

  return { go, popIfCurrent };
}
