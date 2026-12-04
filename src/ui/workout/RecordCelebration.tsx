import { useEffect, useState } from 'react';
import './recordCelebration.css';

export interface Celebration { seq: number; text: string }

export const CELEBRATION_MS = 2000;
const PARTICLES = 14;
const COLORS = ['#ffd54f', '#4fc3f7', '#81c784', '#ff8a65', '#ba68c8'];

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Overlay of an exercise card (absolutely positioned, pointer-events none, no layout impact). A new `seq` restarts it;
 * it hides itself after CELEBRATION_MS. The live region is always mounted so screen readers announce the text.
 * With reduced motion only the text is shown.
 */
export function RecordCelebration({ celebration, durationMs = CELEBRATION_MS }: { celebration: Celebration | null; durationMs?: number }) {
  const [visibleSeq, setVisibleSeq] = useState<number | null>(null);
  const seq = celebration?.seq ?? null;

  useEffect(() => {
    if (seq === null) return;
    setVisibleSeq(seq);
    const t = setTimeout(() => setVisibleSeq(null), durationMs);
    return () => clearTimeout(t);
  }, [seq, durationMs]);

  const show = celebration !== null && visibleSeq === celebration.seq;
  const still = show && prefersReducedMotion();
  return (
    <div className="record-celebration" aria-live="polite" aria-atomic="true" data-testid="record_celebration_live">
      {show && (
        <div key={celebration.seq} className="celebration-body" data-testid="record_celebration">
          {!still && (
            <div className="celebration-particles" aria-hidden="true" data-testid="celebration_particles">
              {Array.from({ length: PARTICLES }, (_, i) => (
                <span key={i} className="celebration-particle" style={{
                  '--angle': `${Math.round((360 / PARTICLES) * i)}deg`,
                  '--dist': `${70 + (i % 3) * 25}px`,
                  background: COLORS[i % COLORS.length],
                } as React.CSSProperties} />
              ))}
            </div>
          )}
          <p className="celebration-text">
            <strong>Neuer Rekord!</strong>
            <span>{celebration.text}</span>
          </p>
        </div>
      )}
    </div>
  );
}
