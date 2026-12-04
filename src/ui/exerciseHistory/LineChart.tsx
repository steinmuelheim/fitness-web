import type { LocalDate } from '../../domain/model';
import { chartCoordinates, yAxisRange, yAxisTicks, yPosition, type ChartPadding } from './chartMath';
import { formatWeight } from '../../domain/dates';
import { formatAxisDate } from './useExerciseHistory';
import './history-chart.css';

const W = 320;
const H = 220;
const PAD: ChartPadding = { l: 44, r: 16, t: 8, b: 24 };

export interface LineChartProps {
  values: number[];
  dates: LocalDate[];
  description: string;
  integerOnly?: boolean;
  testId?: string;
}

export function LineChart({ values, dates, description, integerOnly = false, testId = 'history_chart' }: LineChartProps) {
  const pts = chartCoordinates(values, W, H, PAD);
  const { lo, hi } = yAxisRange(values);
  const ticks = yAxisTicks(lo, hi, { integerOnly });
  const labelY = H - PAD.b + 16;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={description} data-testid={testId}>
      {ticks.map((t, i) => {
        const y = yPosition(t, lo, hi, H, PAD);
        return (
          <g key={i}>
            <line className="chart-grid" x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} />
            <text className="chart-ylabel" x={PAD.l - 6} y={y} textAnchor="end" dominantBaseline="middle">{formatWeight(t)}</text>
          </g>
        );
      })}
      <polyline className="chart-line" points={pts.map(p => `${p.x},${p.y}`).join(' ')} />
      {pts.map((p, i) => <circle key={i} className="chart-point" cx={p.x} cy={p.y} r={3.5} />)}
      <text className="chart-xlabel" x={PAD.l} y={labelY} textAnchor="middle">{formatAxisDate(dates[0])}</text>
      <text className="chart-xlabel" x={W - PAD.r} y={labelY} textAnchor="end">{formatAxisDate(dates[dates.length - 1])}</text>
    </svg>
  );
}
