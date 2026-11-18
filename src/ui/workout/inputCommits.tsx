import { createContext, useContext, useEffect, useMemo, useRef } from 'react';

/** Registry of pending field edits (done sets commit on blur/Enter/flush, not per keystroke). */
export interface InputCommits {
  register: (commit: () => void) => () => void;
  /** Commits every pending edit; call before any action that reads or changes the workout. */
  flush: () => void;
}

export const InputCommitContext = createContext<InputCommits | null>(null);

/**
 * Creates the registry for a screen and flushes it when the page gets hidden (visibilitychange -> hidden,
 * pagehide). The screen additionally flushes on a root-level pointerdown (iOS does not blur an input when a
 * button is tapped).
 */
export function useInputCommits(): InputCommits {
  const set = useRef(new Set<() => void>());
  const commits = useMemo<InputCommits>(() => ({
    register: (fn) => { set.current.add(fn); return () => { set.current.delete(fn); }; },
    flush: () => { for (const fn of [...set.current]) fn(); },
  }), []);
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === 'hidden') commits.flush(); };
    const onHide = () => commits.flush();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
    };
  }, [commits]);
  return commits;
}

const noop = () => undefined;
export function useFlushInputs(): () => void {
  return useContext(InputCommitContext)?.flush ?? noop;
}
