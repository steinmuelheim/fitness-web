import { useEffect, useRef, useState } from 'react';
import { todayLocal } from '../domain/dates';
import type { LocalDate } from '../domain/model';

const TICK_MS = 60_000;

/** Today's local date; refreshes via a 60 s ticker (visible tab only), on visibilitychange->visible and on focus. */
export function useToday(nowFn: () => Date = () => new Date()): LocalDate {
  const nowRef = useRef(nowFn);
  nowRef.current = nowFn;
  const [today, setToday] = useState<LocalDate>(() => todayLocal(nowFn()));

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = () => setToday(todayLocal(nowRef.current()));
    const stop = () => { if (timer !== undefined) { clearInterval(timer); timer = undefined; } };
    const start = () => { stop(); timer = setInterval(refresh, TICK_MS); };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') { refresh(); start(); } else stop();
    };
    refresh();
    if (document.visibilityState !== 'hidden') start();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refresh);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return today;
}
