/** Minus / value / plus control. Taps send deltas (+1 / −1); the controller applies them to the stored value. */
export function Stepper({ testId, label, value, min, max, onDelta }: {
  testId: string; label: string; value: number; min: number; max: number; onDelta: (delta: number) => void;
}) {
  return (
    <div className="stepper">
      <button type="button" className="stepper-btn" data-testid={`${testId}_minus`} aria-label={`${label} verringern`}
        disabled={value <= min} onClick={() => onDelta(-1)}>−</button>
      <output className="stepper-value" data-testid={`${testId}_value`} aria-label={`${label}: ${value}`}>{value}</output>
      <button type="button" className="stepper-btn" data-testid={`${testId}_plus`} aria-label={`${label} erhöhen`}
        disabled={value >= max} onClick={() => onDelta(1)}>+</button>
    </div>
  );
}
