import { useEffect, useRef, useState } from 'react';
import type { Exercise, Settings, Workout } from '../domain/model';
import { useRepo } from './RepoContext';

export interface LiveResult<T> { data: T | undefined; ready: boolean; error: unknown }
export interface LiveOptions { retryDelayMs?: number; maxAttempts?: number }

type Subscribe<T> = (cb: (v: T) => void, onError: (e: unknown) => void) => () => void;

/** Subscribes; on error reports it and re-subscribes with a short backoff (max attempts, then stays in error). */
export function useLiveData<T>(subscribe: Subscribe<T>, opts: LiveOptions = {}): LiveResult<T> {
  const { retryDelayMs = 1000, maxAttempts = 5 } = opts;
  const subRef = useRef(subscribe);
  subRef.current = subscribe;
  const [state, setState] = useState<LiveResult<T>>({ data: undefined, ready: false, error: null });

  useEffect(() => {
    let disposed = false;
    let attempts = 0;
    let unsub: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      unsub?.();
      unsub = undefined;
      let failed = false;
      const u = subRef.current(
        v => {
          if (disposed || failed) return;
          attempts = 0;
          setState({ data: v, ready: true, error: null });
        },
        e => {
          if (disposed || failed) return;
          failed = true;
          setState(s => ({ ...s, error: e ?? new Error('subscription error') }));
          if (attempts < maxAttempts) {
            attempts += 1;
            timer = setTimeout(connect, retryDelayMs);
          }
        },
      );
      if (disposed) u(); else unsub = u;
    };
    connect();

    return () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      unsub?.();
    };
  }, [retryDelayMs, maxAttempts]);

  return state;
}

export function useExercises(opts?: LiveOptions): LiveResult<Exercise[]> {
  const repo = useRepo();
  return useLiveData<Exercise[]>((cb, onError) => repo.observeExercises(cb, onError), opts);
}

export function useWorkouts(opts?: LiveOptions): LiveResult<Workout[]> {
  const repo = useRepo();
  return useLiveData<Workout[]>((cb, onError) => repo.observeWorkouts(cb, onError), opts);
}

export function useSettings(opts?: LiveOptions): LiveResult<Settings> {
  const repo = useRepo();
  return useLiveData<Settings>((cb, onError) => repo.observeSettings(cb, onError), opts);
}
