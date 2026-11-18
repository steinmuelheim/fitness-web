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

/** Double-tap-safe navigation helpers. */
export function useGuardedNavigate() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const pendingGo = useRef<string | null>(null);
  const pendingPop = useRef(false);

  // A committed location change settles any pending navigation.
  useEffect(() => {
    pendingGo.current = null;
    pendingPop.current = false;
  }, [pathname]);

  const go = useCallback((path: string) => {
    if (pendingGo.current === path || pathRef.current === path) return;
    pendingGo.current = path;
    navigate(path);
  }, [navigate]);

  const popIfCurrent = useCallback((path: string) => {
    if (pathRef.current !== path || pendingPop.current) return;
    pendingPop.current = true;
    navigate(-1);
  }, [navigate]);

  return { go, popIfCurrent };
}
