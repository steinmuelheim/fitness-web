import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useRepo } from '../../app/RepoContext';
import { useGuardedNavigate } from '../../app/nav';
import { QuickEntryController, type QuickEntryOptions, type QuickState } from './quickEntry';

const LOADING: QuickState = {
  date: '1970-01-01', groups: [], note: '', maxDate: '9999-12-31', loaded: false, notFound: false, saving: false, saveError: false, conflict: false,
};
const noopSubscribe = () => () => undefined;

/** One QuickEntryController per mount (created in an effect: StrictMode safe), disposed on unmount. */
export function useQuickEntry(opts: QuickEntryOptions = {}) {
  const repo = useRepo();
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const [controller, setController] = useState<QuickEntryController | null>(null);
  const { pathname } = useLocation();
  const { popIfCurrent } = useGuardedNavigate();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const { editId } = opts;

  useEffect(() => {
    const c = new QuickEntryController(repo, { ...optsRef.current, editId });
    setController(c);
    void c.init().catch(() => undefined);
    return () => c.dispose();
  }, [repo, editId]);

  const subscribe = useCallback((cb: () => void) => (controller ? controller.subscribe(cb) : noopSubscribe()), [controller]);
  const state = useSyncExternalStore(subscribe, () => (controller ? controller.getState() : LOADING));

  const save = useCallback(async () => {
    const path = pathRef.current;
    if ((await controller?.save()) === 'saved') popIfCurrent(path);
  }, [controller, popIfCurrent]);
  const cancel = useCallback(() => popIfCurrent(pathRef.current), [popIfCurrent]);

  return { state, controller, save, cancel };
}
