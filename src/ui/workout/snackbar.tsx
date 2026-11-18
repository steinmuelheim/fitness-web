import { useCallback, useEffect, useRef, useState } from 'react';

export interface SnackbarItem {
  message: string;
  action?: { label: string; testId?: string; onAction: () => void };
  /** Replaces the current snackbar instead of queueing behind it (undo must never wait). */
  priority?: boolean;
  /** Identifies the snackbar for `hide(key)`. */
  key?: string;
}
interface Entry extends SnackbarItem { id: number }

/** Queue of snackbars; the current one hides itself after `autoHideMs`. A priority item replaces the current one. */
export function useSnackbar(autoHideMs = 6000) {
  const [current, setCurrent] = useState<Entry | null>(null);
  const queue = useRef<Entry[]>([]);
  const seq = useRef(0);
  const currentRef = useRef<Entry | null>(null);
  const set = (e: Entry | null) => { currentRef.current = e; setCurrent(e); };

  const next = useCallback(() => { set(queue.current.shift() ?? null); }, []);

  const show = useCallback((item: SnackbarItem) => {
    const entry = { ...item, id: ++seq.current };
    const cur = currentRef.current;
    if (item.priority || cur === null) { set(entry); return; }
    const last = queue.current.at(-1) ?? cur;
    if (last.message === item.message && !item.action) return; // same hint twice in a row
    queue.current.push(entry);
  }, []);

  const hide = useCallback((key: string) => {
    queue.current = queue.current.filter(e => e.key !== key);
    if (currentRef.current?.key === key) next();
  }, [next]);

  const id = current?.id;
  useEffect(() => {
    if (id === undefined) return;
    const t = setTimeout(next, autoHideMs);
    return () => clearTimeout(t);
  }, [id, autoHideMs, next]);

  return { current, show, hide, dismiss: next };
}

/** Always-mounted polite live region so screen readers announce new messages. */
export function SnackbarHost({ current, onDismiss }: { current: SnackbarItem | null; onDismiss: () => void }) {
  return (
    <div className="snackbar-host" aria-live="polite" data-testid="snackbar_host">
      {current && (
        <div className="snackbar" data-testid="snackbar">
          <span className="snackbar-text">{current.message}</span>
          {current.action && (
            <button type="button" className="snackbar-action" data-testid={current.action.testId}
              onClick={() => { current.action!.onAction(); onDismiss(); }}>
              {current.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
