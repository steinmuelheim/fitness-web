import { createContext, useContext, useState, type ReactNode } from 'react';
import { FitnessDb } from '../data/db';
import { FitnessRepository } from '../data/repository';

const RepoContext = createContext<FitnessRepository | null>(null);

/** Provides ONE repository (default: over a default FitnessDb); tests inject their own. */
export function RepoProvider({ repository, children }: { repository?: FitnessRepository; children: ReactNode }) {
  const [own] = useState(() => repository ?? new FitnessRepository(new FitnessDb()));
  return <RepoContext.Provider value={repository ?? own}>{children}</RepoContext.Provider>;
}

export function useRepo(): FitnessRepository {
  const r = useContext(RepoContext);
  if (!r) throw new Error('useRepo must be used inside <RepoProvider>');
  return r;
}
