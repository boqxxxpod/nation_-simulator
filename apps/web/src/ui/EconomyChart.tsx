import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { EconomyState } from '../../../../packages/domain/src/index';
import './EconomyChart.css';

type Observation = { month: number; gdp: number; cpi: number };
type Range = 6 | 12 | 'all';

// Authored scenario background. Both indices use the inauguration month as 100.
const briefing: readonly Observation[] = [
  { month: -5, gdp: 99.12, cpi: 98.60 },
  { month: -4, gdp: 99.49, cpi: 98.84 },
  { month: -3, gdp: 99.43, cpi: 99.16 },
  { month: -2, gdp: 99.82, cpi: 99.41 },
  { month: -1, gdp: 99.94, cpi: 99.65 },
];

const formats = { gdp: '実質GDP', cpi: '消費者物価' };
const series = ['gdp', 'cpi'] as const;
const chartHeight = 138;
const bottom = 116;
const top = 10;

function monthLabel(month: number) {
  if (month === 0) return '就任時';
  if (month < 0) return `就任${-month}か月前`;
  return `就任${month}か月後`;
}

export function EconomyChart({ history }: { history: readonly EconomyState[] }) {
  const [range, setRange] = useState<Range>(6);
  const [activeMonth, setActiveMonth] = useState<number | null>(null);
  const id = useId();
  const base = history[0];
  if (!base) return null;

  const observations = history.map(({ month, gdp, cpi }) => ({
    month,
    gdp: 100 * gdp / base.gdp,
    cpi: 100 * cpi / base.cpi,
  }));
  const timeline = base.month === 0 ? [...briefing, ...observations] : observations;
  const visible = range === 'all' ? timeline : timeline.slice(-range);
  const lastIndex = visible.length - 1;
  const latest = visible[lastIndex];
  const active = visible.find(p => p.month === activeMonth);
  const values = visible.flatMap(p => [p.gdp, p.cpi]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const interval = Math.max(0.5, 0.5 * 2 ** Math.ceil(Math.log2(Math.max(max - min, 1) / 1.5)));
  const low = Math.floor(min / interval) * interval;
  const high = Math.max(low + 2 * interval, Math.ceil(max / interval) * interval);
  const ticks = Array.from({ length: Math.round((high - low) / interval) + 1 }, (_, i) => low + i * interval);
  const x = (month: number) => 100 * (month - visible[0].month) / Math.max(1, latest.month - visible[0].month);
  const y = (value: number) => bottom - (value - low) / (high - low) * (bottom - top);
  const labels = [...new Set([0, Math.round(lastIndex / 3), Math.round(2 * lastIndex / 3), lastIndex])];
  const line = (points: Observation[], key: typeof series[number]) =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(p.month)} ${y(p[key])}`).join(' ');
  const setFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - box.left) / box.width;
    const i = Math.min(lastIndex, Math.max(0, Math.round(fraction * lastIndex)));
    setActiveMonth(visible[i].month);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = active ? visible.indexOf(active) : lastIndex;
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = lastIndex; break;
      case 'ArrowLeft':
      case 'ArrowDown': next = Math.max(0, idx - 1); break;
      case 'ArrowRight':
      case 'ArrowUp': next = Math.min(lastIndex, idx + 1); break;
      case 'Escape': setActiveMonth(null); return;
      default: return;
    }
    event.preventDefault();
    setActiveMonth(visible[next].month);
  };
  const announcement = active ?? latest;

  return <section className="economy-chart" aria-labelledby={id}>
    <div className="economy-chart__header">
      <h2 id={id}>経済指標の推移</h2>
      <div className="economy-chart__ranges" role="group" aria-label="グラフの表示期間">
        {([6, 12, 'all'] as const).map(period =>
          <button type="button" key={period} aria-pressed={period === range}
            onClick={() => { setRange(period); setActiveMonth(null); }}>
            {period === 'all' ? '全期間' : `${period}か月`}
          </button>)}
      </div>
    </div>
    <div className="economy-chart__legend">
      {series.map(key => <span key={key}><i className={`economy-chart__swatch economy-chart__swatch--${key}`} />{formats[key]}</span>)}
      <small>{base.month === 0 ? '就任時' : monthLabel(base.month)} = 100</small>
    </div>
    <div className="economy-chart__figure">
      <div className="economy-chart__scale" aria-hidden="true">
        {ticks.map(tick => <span key={tick} style={{ top: y(tick) }}>{Number.isInteger(tick) ? tick : tick.toFixed(1)}</span>)}
      </div>
      <div className="economy-chart__plot" tabIndex={0} role="slider"
        aria-label="月別経済指標" aria-valuemin={visible[0].month} aria-valuemax={latest.month}
        aria-valuenow={announcement.month}
        aria-valuetext={`${monthLabel(announcement.month)}、実質GDP ${announcement.gdp.toFixed(2)}、消費者物価 ${announcement.cpi.toFixed(2)}`}
        onPointerMove={setFromPointer} onPointerDown={setFromPointer}
        onPointerLeave={event => { if (event.pointerType === 'mouse') setActiveMonth(null); }}
        onFocus={() => setActiveMonth(previous => previous ?? latest.month)}
        onBlur={() => setActiveMonth(null)} onKeyDown={onKey}>
        <svg viewBox={`0 0 100 ${chartHeight}`} preserveAspectRatio="none" aria-hidden="true">
          {ticks.map(tick => <line key={tick} x1="0" x2="100" y1={y(tick)} y2={y(tick)} className="economy-chart__grid" />)}
          {series.map(key => <g key={key} className={`economy-chart__series--${key}`}>
            <path className="economy-chart__line economy-chart__line--prior" d={line(visible.filter(p => p.month <= 0), key)} />
            <path className="economy-chart__line" d={line(visible.filter(p => p.month >= 0), key)} />
          </g>)}
          {active && <line x1={x(active.month)} x2={x(active.month)} y1={top} y2={bottom} className="economy-chart__cursor" />}
        </svg>
        {series.map(key => <i key={key} aria-hidden="true" className={`economy-chart__point economy-chart__point--${key}`}
          style={{ left: `${x(announcement.month)}%`, top: y(announcement[key]) }} />)}
        <div className="economy-chart__months" aria-hidden="true">
          {labels.map(i => {
            const month = visible[i].month;
            return <span key={i} data-align={i === 0 ? 'left' : i === lastIndex ? 'right' : undefined}
              style={{ left: `${x(month)}%` }}>{month === 0 ? '就任時' : month < 0 ? `${-month}か月前` : `${month}か月`}</span>;
          })}
        </div>
        {active && <div aria-hidden="true" className="economy-chart__tooltip"
          style={x(active.month) < 50 ? { left: `calc(${x(active.month)}% + 7px)` } : { right: `calc(${100 - x(active.month)}% + 7px)` }}>
          <strong>{monthLabel(active.month)}</strong>
          {series.map(key => <span key={key}>{formats[key]} <b>{active[key].toFixed(2)}</b></span>)}
        </div>}
      </div>
    </div>
    {visible[0].month < 0 && <p className="economy-chart__note">破線はシナリオ設定に基づく就任前の参考値</p>}
  </section>;
}

export default EconomyChart;
