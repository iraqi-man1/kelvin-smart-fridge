import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import {
  ArrowDown, ArrowUp, Binary, Refrigerator, CircleAlert, CircleDot, Gauge, Grid3x3, LayoutGrid, Minus, Radar as RadarIcon, Thermometer,
  type LucideIcon,
} from 'lucide-react';
import { ScaleBar, niceStep } from './Charts';
import { exceeds, fmt, limitFor, metricInfo, metrics, scaleMax, shortTime } from './data';
import { useT } from './i18n';
import { CountUp } from './Showcase';
import { TwinView } from './Twin';
import type { Metric, ReadoutStyle, Reading, Settings } from './types';

/** Every way the four readings can be drawn. The first is the original look. */
export const readoutStyles: { id: ReadoutStyle; icon: LucideIcon }[] = [
  { id: 'cards', icon: LayoutGrid }, { id: 'gauge', icon: Gauge }, { id: 'heatmap', icon: Grid3x3 }, { id: 'tubes', icon: Thermometer },
  { id: 'rings', icon: CircleDot }, { id: 'radar', icon: RadarIcon }, { id: 'led', icon: Binary }, { id: 'twin', icon: Refrigerator },
];
export const isReadoutStyle = (v: unknown): v is ReadoutStyle => readoutStyles.some(s => s.id === v);

/* ------------------------------------------------------------------ shared ---- */

/** One measurement, ready to draw: its value, its limit, and where both sit on the metric's scale. */
type Row = {
  metric: Metric; name: string; short: string; unit: string; color: string; sensor: string; digits: number;
  value?: number; text: string; over: boolean; delta?: number;
  limit: number; max: number;
  /** 0–1 along the metric's own scale (the same scale the cards' bar uses). */
  scale: number; limitAt: number;
  /** The value as a share of its limit (1 = at the limit). */
  ofLimit: number;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Safe inside url(#…): React's generated ids can hold characters that break it. */
const useDomId = () => useId().replace(/[^a-zA-Z0-9_-]/g, '');

function buildRows(t: ReturnType<typeof useT>['t'], settings: Settings, latest?: Reading, previous?: Reading): Row[] {
  return metrics.map(metric => {
    const info = metricInfo[metric], value = latest?.[metric];
    const limit = limitFor(metric, settings), max = scaleMax(metric, value, settings);
    return {
      metric, name: t.metric[metric].name, short: t.metric[metric].short, unit: info.unit, color: info.color, sensor: info.sensor, digits: info.digits,
      value, text: fmt(metric, value), over: value !== undefined && exceeds(metric, value, settings),
      delta: value !== undefined && previous ? +(value - previous[metric]).toFixed(info.digits) : undefined,
      limit, max, scale: clamp01((value ?? 0) / max), limitAt: clamp01(limit / max), ofLimit: value === undefined ? 0 : value / limit,
    };
  });
}

/** Degrees clockwise from 12 o'clock, on a circle. */
const polar = (cx: number, cy: number, r: number, deg: number) => {
  const a = deg * Math.PI / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)] as const;
};
const arcPath = (cx: number, cy: number, r: number, from: number, to: number) => {
  const [x1, y1] = polar(cx, cy, r, from), [x2, y2] = polar(cx, cy, r, to);
  return `M${x1.toFixed(2)},${y1.toFixed(2)}A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(2)},${y2.toFixed(2)}`;
};

/** Major ticks every "nice" step, minor ones five to a step. */
function ticksFor(max: number) {
  const step = niceStep(max, 5), minor = step / 5, n = Math.floor(max / minor + 1e-6);
  return Array.from({ length: n + 1 }, (_, i) => ({ v: +(i * minor).toFixed(4), major: i % 5 === 0 }));
}
const tickText = (v: number) => String(+v.toFixed(1));

/** Moves from 0 to the target on mount (a start-up sweep), then follows it. Reduced motion: no sweep. */
function useSweep(target: number, sweepTo = 1) {
  const [v, setV] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current && !reduced()) {
      first.current = false;
      setV(sweepTo);
      const id = setTimeout(() => setV(target), 650);
      return () => clearTimeout(id);
    }
    first.current = false;
    setV(target);
  }, [target, sweepTo]);
  return v;
}

/** False for the first frame, true after: lets a CSS transition play when something appears. */
function useMounted() {
  const [on, setOn] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(id); }, []);
  return on;
}

/** Eases a list of numbers towards new targets (starts from zero, so shapes grow in). */
function useTween(targets: number[], ms = 750) {
  const [vals, setVals] = useState(() => targets.map(() => 0));
  const from = useRef(vals);
  const key = targets.join(',');
  useEffect(() => {
    if (reduced()) { from.current = targets; setVals(targets); return; }
    const start = performance.now(), a = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms), e = 1 - (1 - k) ** 3;
      const cur = targets.map((v, i) => a[i] + (v - a[i]) * e);
      from.current = cur; setVals(cur);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return vals;
}

function CardHead({ row }: { row: Row }) {
  return <header><span className="swatch" style={{ background: row.color }}/><h2>{row.name}</h2><span className="source mono">{row.sensor}</span></header>;
}

/** The trend against the previous reading (or the alert), and the limit. */
function Meta({ row }: { row: Row }) {
  const { t } = useT();
  const Trend = row.delta === undefined || row.delta === 0 ? Minus : row.delta > 0 ? ArrowUp : ArrowDown;
  return <div className="metric-meta">
    {row.over ? <span className="state alert"><CircleAlert size={14}/>{t.card.above}</span>
      : <span className="trend"><Trend size={14}/><span className="mono" dir="ltr">{row.delta === undefined ? '—' : `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(row.digits)}`}</span> {t.card.vsPrevious}</span>}
    <span className="limit-note">{t.card.max} <span className="mono" dir="ltr">{row.limit}</span></span>
  </div>;
}

const reading = (row: Row) => `${row.name} ${row.text} ${row.unit}`;

/* -------------------------------------------------------------------- cards ---- */

function CardsView({ rows, settings }: { rows: Row[]; settings: Settings }) {
  return <>{rows.map(row => <article className={`metric-card ${row.metric} ${row.over ? 'is-over' : ''}`} key={row.metric}>
    <CardHead row={row}/>
    <div className="metric-value" dir="ltr"><strong className="mono">{row.value === undefined ? row.text : <CountUp value={row.value} digits={row.digits}/>}</strong><span>{row.unit}</span></div>
    <Meta row={row}/>
    <ScaleBar metric={row.metric} value={row.value} settings={settings}/>
  </article>)}</>;
}

/* -------------------------------------------------------- speedometer (gauge) ---- */

const G_START = -135, G_SWEEP = 270;

function GaugeDial({ row }: { row: Row }) {
  const p = useSweep(row.scale);
  const cx = 100, cy = 100, R = 84;
  const at = (frac: number) => G_START + frac * G_SWEEP;
  const needle = at(p);
  const lit = row.over ? 'var(--alert)' : row.color;
  return <svg className="gauge" viewBox="0 0 200 180" role="img" aria-label={reading(row)}>
    <path className="gauge-track" d={arcPath(cx, cy, R, G_START, G_START + G_SWEEP)}/>
    {row.limitAt < 1 && <path className="gauge-zone" d={arcPath(cx, cy, R, at(row.limitAt), G_START + G_SWEEP)}/>}
    <path className="gauge-fill" d={arcPath(cx, cy, R, G_START, G_START + G_SWEEP)} pathLength={100} stroke={lit}
      strokeDasharray={`${(p * 100).toFixed(2)} 100`} style={{ opacity: p > 0.004 ? 1 : 0 }}/>
    {ticksFor(row.max).map(({ v, major }) => {
      const a = at(v / row.max), [x1, y1] = polar(cx, cy, 74, a), [x2, y2] = polar(cx, cy, major ? 65 : 70, a);
      return <line key={v} className={major ? 'gauge-tick major' : 'gauge-tick'} x1={x1} y1={y1} x2={x2} y2={y2}/>;
    })}
    {ticksFor(row.max).filter(k => k.major).map(({ v }) => {
      const [x, y] = polar(cx, cy, 53, at(v / row.max));
      return <text key={v} className="gauge-num" x={x} y={y} textAnchor="middle" dominantBaseline="central">{tickText(v)}</text>;
    })}
    {(() => {
      const a = at(row.limitAt), [x1, y1] = polar(cx, cy, 78, a), [x2, y2] = polar(cx, cy, 93, a);
      return <line className="gauge-limit" x1={x1} y1={y1} x2={x2} y2={y2}/>;
    })()}
    <g className="gauge-needle" style={{ transform: `rotate(${needle}deg)`, transformOrigin: `${cx}px ${cy}px` }}>
      <path d={`M${cx},${cy - 71} L${cx + 3.4},${cy} L${cx},${cy + 13} L${cx - 3.4},${cy} Z`} fill={row.over ? 'var(--alert)' : 'var(--ink)'}/>
    </g>
    <circle className="gauge-hub" cx={cx} cy={cy} r="8"/><circle cx={cx} cy={cy} r="2.6" fill={row.over ? 'var(--alert)' : 'var(--ink)'}/>
    <text className={`gauge-value mono ${row.over ? 'over' : ''}`} x={cx} y="162" textAnchor="middle">{row.text}</text>
    <text className="gauge-unit" x={cx} y="176" textAnchor="middle">{row.unit}</text>
  </svg>;
}

function GaugeView({ rows }: { rows: Row[] }) {
  return <>{rows.map(row => <article className={`metric-card gauge-card ${row.over ? 'is-over' : ''}`} key={row.metric}>
    <CardHead row={row}/><GaugeDial row={row}/><Meta row={row}/>
  </article>)}</>;
}

/* ------------------------------------------------- heatmap (contribution grid) ---- */

const HM_COLS = 24, HM_ROWS = 6, HM_STEP = 10 * 60000;
const HM_LEVELS = [32, 54, 78, 100]; // how much of the metric's colour each of the four levels carries

type HeatCell = { t: number; v?: number; over: boolean; future: boolean; current: boolean };

/** The last 24 hours in ten-minute squares, one column per clock hour (top to bottom = oldest to newest in the hour). */
function heatCells(readings: Reading[], metric: Metric, limit: number, now: number): HeatCell[] {
  const hour = new Date(now); hour.setMinutes(0, 0, 0);
  const start = hour.getTime() - (HM_COLS - 1) * 3600000, n = HM_COLS * HM_ROWS;
  const sum = new Array<number>(n).fill(0), count = new Array<number>(n).fill(0), top = new Array<number>(n).fill(-Infinity);
  for (const r of readings) {
    const k = Math.floor((r.timestamp - start) / HM_STEP);
    if (k < 0 || k >= n) continue;
    sum[k] += r[metric]; count[k]++; top[k] = Math.max(top[k], r[metric]);
  }
  return Array.from({ length: n }, (_, k) => {
    const t = start + k * HM_STEP;
    return { t, v: count[k] ? sum[k] / count[k] : undefined, over: count[k] > 0 && top[k] >= limit, future: t > now, current: t <= now && now < t + HM_STEP };
  });
}

function HeatCard({ row, readings, now, settings }: { row: Row; readings: Reading[]; now: number; settings: Settings }) {
  const { t } = useT();
  const minute = Math.floor(now / 60000);
  const cells = useMemo(() => heatCells(readings, row.metric, limitFor(row.metric, settings), minute * 60000), [readings, row.metric, settings, minute]);
  const [hover, setHover] = useState<number | null>(null);
  const seen = cells.filter(c => c.v !== undefined).map(c => c.v!);
  const lo = seen.length ? Math.min(...seen) : 0, hi = seen.length ? Math.max(...seen) : 0;
  const level = (v: number) => hi - lo < 1e-9 ? 2 : Math.min(3, Math.floor((v - lo) / (hi - lo) * 4));
  const shade = (i: number) => `color-mix(in srgb, ${row.color} ${HM_LEVELS[i]}%, var(--track))`;
  const hoverCell = hover === null ? null : cells[hover];
  return <article className={`metric-card heat-card ${row.over ? 'is-over' : ''}`}>
    <CardHead row={row}/>
    <div className="metric-value" dir="ltr"><strong className="mono">{row.value === undefined ? row.text : <CountUp value={row.value} digits={row.digits}/>}</strong><span>{row.unit}</span></div>
    <Meta row={row}/>
    <div className="hm-grid" dir="ltr" role="img" aria-label={`${reading(row)} · ${t.view.heatTitle}`} onPointerLeave={() => setHover(null)}>
      {cells.map((c, k) => <i key={k} onPointerEnter={() => setHover(k)}
        className={`hm-cell${c.future ? ' future' : c.v === undefined ? ' empty' : c.over ? ' over' : ''}${c.current ? ' now' : ''}`}
        style={c.v !== undefined && !c.over ? { background: shade(level(c.v)) } : undefined}/>)}
    </div>
    <div className="hm-hours" dir="ltr" aria-hidden="true">{Array.from({ length: HM_COLS / 4 }, (_, i) => <span key={i}>{shortTime(cells[i * 4 * HM_ROWS].t)}</span>)}</div>
    <div className="hm-foot">
      <span className="hm-read" dir="ltr">{hoverCell
        ? <><b className="mono">{shortTime(hoverCell.t)}</b> · {hoverCell.v === undefined ? (hoverCell.future ? '—' : t.view.noData) : <><b className="mono">{fmt(row.metric, hoverCell.v)}</b> {row.unit}{hoverCell.over ? ` · ${t.view.overLimit}` : ''}</>}</>
        : t.view.heatTitle}</span>
      <span className="hm-legend" aria-hidden="true">{t.view.less}{HM_LEVELS.map((_, i) => <i key={i} style={{ background: shade(i) }}/>)}{t.view.more}<i className="over"/>{t.view.overLimit}</span>
    </div>
  </article>;
}

function HeatView({ rows, readings, now, settings }: { rows: Row[]; readings: Reading[]; now: number; settings: Settings }) {
  const { t } = useT();
  return <>{rows.map(row => <HeatCard key={row.metric} row={row} readings={readings} now={now} settings={settings}/>)}
    <p className="view-hint span-all">{t.view.heatHint}</p></>;
}

/* ----------------------------------------------------------- liquid tubes ---- */

function Tube({ row }: { row: Row }) {
  const id = useDomId();
  const left = 30, w = 40, top = 12, H = 188, fill = clamp01(row.scale);
  const y = (frac: number) => top + H * (1 - frac);
  // A wave one period (80) long, drawn wider than the tube so it can slide sideways forever.
  const wave = (() => {
    let d = `M${left - 80},0 Q${left - 60},-7 ${left - 40},0`;
    for (let x = left; x <= left + w + 80; x += 40) d += ` T${x},0`;
    return `${d} V${H + 20} H${left - 80} Z`;
  })();
  const liquid = row.over ? 'var(--alert)' : row.color;
  return <svg className="tube" viewBox="0 0 120 212" role="img" aria-label={reading(row)}>
    <defs><clipPath id={`${id}-clip`}><rect x={left} y={top} width={w} height={H} rx={w / 2}/></clipPath></defs>
    <rect className="tube-glass" x={left} y={top} width={w} height={H} rx={w / 2}/>
    <g clipPath={`url(#${id}-clip)`}>
      <g className={`tube-level ${row.over ? 'over' : ''}`} style={{ transform: `translateY(${((1 - fill) * H).toFixed(1)}px)`, color: liquid }}>
        <g transform={`translate(0 ${top})`}>
          <path className="wave back" d={wave}/><path className="wave front" d={wave}/>
          {fill > 0.08 && [0, 1, 2].map(k => <circle key={k} className={`bubble b${k}`} cx={left + 11 + k * 9} cy={fill * H - 6} r={2 + (k % 2)} style={{ '--rise': `${Math.max(0, fill * H - 14)}px` } as CSSProperties}/>)}
        </g>
      </g>
    </g>
    <rect className="tube-shine" x={left + 6} y={top + 12} width="5" height={H - 34} rx="2.5"/>
    {ticksFor(row.max).map(({ v, major }) => <g key={v}>
      <line className={major ? 'tube-tick major' : 'tube-tick'} x1={left + w + 4} x2={left + w + (major ? 11 : 8)} y1={y(v / row.max)} y2={y(v / row.max)}/>
      {major && <text className="tube-num" x={left + w + 15} y={y(v / row.max)} dominantBaseline="central">{tickText(v)}</text>}
    </g>)}
    <line className="tube-limit" x1={left - 8} x2={left + w + 4} y1={y(row.limitAt)} y2={y(row.limitAt)}/>
    <text className="tube-limit-num" x={left - 11} y={y(row.limitAt)} textAnchor="end" dominantBaseline="central">{row.limit}</text>
  </svg>;
}

function TubesView({ rows }: { rows: Row[] }) {
  return <>{rows.map(row => <article className={`metric-card tube-card ${row.over ? 'is-over' : ''}`} key={row.metric}>
    <CardHead row={row}/>
    <div className="tube-body">
      <Tube row={row}/>
      <div className="tube-read">
        <div className="metric-value" dir="ltr"><strong className={`mono ${row.over ? 'over' : ''}`}>{row.text}</strong><span>{row.unit}</span></div>
        <Meta row={row}/>
      </div>
    </div>
  </article>)}</>;
}

/* ------------------------------------------------------- shared list (rings, radar) ---- */

function ValueList({ rows, active, onPick }: { rows: Row[]; active?: Metric; onPick?: (m: Metric) => void }) {
  const { t } = useT();
  return <ul className="val-list">{rows.map(row => {
    const body = <>
      <span className="swatch" style={{ background: row.color }}/>
      <span className="val-name">{row.name}<small className="mono">{row.sensor}</small></span>
      <span className="val-num" dir="ltr"><b className={`mono ${row.over ? 'over' : ''}`}>{row.text}</b> {row.unit}</span>
      <span className={`val-pct ${row.over ? 'over' : ''}`} dir="ltr">{row.over && <CircleAlert size={13}/>}<b className="mono">{Math.round(row.ofLimit * 100)}%</b> {t.view.ofLimit}</span>
    </>;
    return <li key={row.metric}>{onPick
      ? <button type="button" className={`val-row ${active === row.metric ? 'active' : ''}`} aria-pressed={active === row.metric} onClick={() => onPick(row.metric)} onMouseEnter={() => onPick(row.metric)} onFocus={() => onPick(row.metric)}>{body}</button>
      : <div className="val-row">{body}</div>}</li>;
  })}</ul>;
}

/* ------------------------------------------------------------------- rings ---- */

function RingsView({ rows }: { rows: Row[] }) {
  const { t } = useT();
  const [pick, setPick] = useState<Metric | null>(null);
  const focus = rows.find(r => r.metric === (pick ?? rows.find(x => x.over)?.metric ?? 'temperature')) ?? rows[0];
  const filled = useMounted(); // the rings fill in once they are on screen
  const radii = [102, 84, 66, 48];
  return <section className="panel view-panel ring-panel span-all">
    <div className="ring-wrap">
      <svg className="rings" viewBox="0 0 240 240" role="img" aria-label={rows.map(reading).join(', ')}>
        {rows.map((row, i) => {
          const frac = clamp01(row.ofLimit) * (filled ? 1 : 0), faded = focus.metric !== row.metric;
          return <g key={row.metric} className={`ring ${faded ? 'faded' : ''}`}>
            <circle className="ring-track" cx="120" cy="120" r={radii[i]}/>
            <circle className="ring-fill" cx="120" cy="120" r={radii[i]} pathLength={100} stroke={row.over ? 'var(--alert)' : row.color}
              strokeDasharray={`${(frac * 100).toFixed(2)} 100`} style={{ opacity: frac > 0.004 ? 1 : 0 }} transform="rotate(-90 120 120)"/>
          </g>;
        })}
        <text className={`ring-big mono ${focus.over ? 'over' : ''}`} x="120" y="118" textAnchor="middle" dominantBaseline="central">{focus.text}</text>
        <text className="ring-unit" x="120" y="140" textAnchor="middle">{focus.unit}</text>
      </svg>
      <div className="ring-side">
        <ValueList rows={rows} active={focus.metric} onPick={setPick}/>
        <p className="view-hint">{t.view.ringsHint}</p>
      </div>
    </div>
  </section>;
}

/* ------------------------------------------------------------------- radar ---- */

const RADAR = { cx: 200, cy: 148, R: 80, out: 1.25 };
const RADAR_ANGLES: Record<Metric, number> = { temperature: 0, humidity: 90, eco2: 180, tvoc: 270 };

function RadarView({ rows, previous, settings }: { rows: Row[]; previous?: Reading; settings: Settings }) {
  const { t } = useT();
  const { cx, cy, R, out } = RADAR;
  const shape = (fracs: number[]) => fracs.map((f, i) => polar(cx, cy, Math.min(f, out) * R, RADAR_ANGLES[rows[i].metric]).map(n => n.toFixed(1)).join(',')).join(' ');
  const now = useTween(rows.map(r => r.ofLimit));
  const before = previous ? metrics.map(m => previous[m] / limitFor(m, settings)) : null;
  const anyOver = rows.some(r => r.over);
  return <section className="panel view-panel radar-panel span-all">
    <div className="ring-wrap">
      <svg className="radar" viewBox="0 0 400 296" role="img" aria-label={rows.map(reading).join(', ')}>
        {[0.25, 0.5, 0.75, 1, out].map(f => <circle key={f} className={f === 1 ? 'radar-ring limit' : f === out ? 'radar-ring edge' : 'radar-ring'} cx={cx} cy={cy} r={f * R}/>)}
        {rows.map(row => { const [x, y] = polar(cx, cy, out * R, RADAR_ANGLES[row.metric]); return <line key={row.metric} className="radar-axis" x1={cx} y1={cy} x2={x} y2={y}/>; })}
        <g className="radar-sweep" style={{ transformOrigin: `${cx}px ${cy}px` }}>
          {[0, 6, 12, 18, 24, 30].map((d, i) => { const [x, y] = polar(cx, cy, out * R, -d); return <line key={d} x1={cx} y1={cy} x2={x} y2={y} strokeOpacity={0.5 / (1 + i * 0.9)}/>; })}
        </g>
        {before && <polygon className="radar-before" points={shape(before)}/>}
        <polygon className={`radar-shape ${anyOver ? 'over' : ''}`} points={shape(now)}/>
        {rows.map((row, i) => { const [x, y] = polar(cx, cy, Math.min(now[i], out) * R, RADAR_ANGLES[row.metric]);
          return <circle key={row.metric} className="radar-dot" cx={x} cy={y} r="5.5" fill={row.over ? 'var(--alert)' : row.color}/>; })}
        {rows.map(row => {
          const a = RADAR_ANGLES[row.metric], [x, y] = polar(cx, cy, out * R + 14, a);
          const anchor = a === 90 ? 'start' : a === 270 ? 'end' : 'middle';
          const dy = a === 0 ? -18 : a === 180 ? 6 : -7;
          return <text key={row.metric} className={`radar-label ${row.over ? 'over' : ''}`} x={x} y={y + dy} textAnchor={anchor}>
            <tspan x={x}>{row.short}</tspan><tspan x={x} dy="15" className="mono">{Math.round(row.ofLimit * 100)}%</tspan></text>;
        })}
        <text className="radar-limit-note" x={cx + 3} y={cy - R - 3}>{t.view.limit}</text>
      </svg>
      <div className="ring-side">
        <ValueList rows={rows}/>
        <p className="view-hint">{t.view.radarHint}{before && <><br/><span className="radar-key"><i/>{t.view.previous}</span></>}</p>
      </div>
    </div>
  </section>;
}

/* ------------------------------------------------------------- LED display ---- */

// Seven-segment digits: segment shapes on a 20 × 36 cell.
const hs = (x: number, y: number, len: number) => `${x},${y} ${x + 2},${y - 2} ${x + len - 2},${y - 2} ${x + len},${y} ${x + len - 2},${y + 2} ${x + 2},${y + 2}`;
const vs = (x: number, y: number, len: number) => `${x},${y} ${x + 2},${y + 2} ${x + 2},${y + len - 2} ${x},${y + len} ${x - 2},${y + len - 2} ${x - 2},${y + 2}`;
const SEGMENT_SHAPES: Record<string, string> = {
  a: hs(4, 3, 12), g: hs(4, 18, 12), d: hs(4, 33, 12), f: vs(2, 5, 12), b: vs(18, 5, 12), e: vs(2, 19, 12), c: vs(18, 19, 12),
};
const DIGIT_SEGMENTS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': '',
};
const LED_COLORS: Record<Metric, string> = { temperature: '#ff8a4c', humidity: '#5cb4ff', eco2: '#3ddcae', tvoc: '#ff6fa0' };
const LED_STEPS = 24, CELL = 26;

/** "26.0" → digits with the point attached to the digit before it, right-aligned in `cells` cells. */
function SevenSeg({ text, cells }: { text: string; cells: number }) {
  const chars: { ch: string; dp: boolean }[] = [];
  for (const c of text === '—' ? ['-'] : text) { if (c === '.' && chars.length) chars[chars.length - 1].dp = true; else chars.push({ ch: c, dp: false }); }
  const padded = [...Array.from({ length: Math.max(0, cells - chars.length) }, () => ({ ch: ' ', dp: false })), ...chars];
  return <svg className="seg" viewBox={`0 0 ${padded.length * CELL + 4} 40`} aria-hidden="true">
    {padded.map((d, i) => <g key={i} transform={`translate(${i * CELL + 5} 1) skewX(-6)`}>
      {Object.entries(SEGMENT_SHAPES).map(([k, pts]) => <polygon key={k} points={pts} className={DIGIT_SEGMENTS[d.ch]?.includes(k) ? 'on' : 'off'}/>)}
      <circle cx="23" cy="33" r="2.1" className={d.dp ? 'on' : 'off'}/>
    </g>)}
  </svg>;
}

function LedView({ rows, settings }: { rows: Row[]; settings: Settings }) {
  const { t } = useT();
  return <section className="led-panel span-all" dir="ltr">
    <header className="led-head"><i className="led-power"/><span>{settings.deviceName}</span><span className="led-room">{settings.room}</span></header>
    <div className="led-grid">{rows.map(row => <div key={row.metric} className={`led-mod ${row.over ? 'over' : ''}`} style={{ '--led': LED_COLORS[row.metric] } as CSSProperties} role="img" aria-label={reading(row)}>
      <div className="led-label"><span>{row.name}</span><small>{row.sensor}</small></div>
      <div className="led-digits"><SevenSeg text={row.text} cells={4}/><span className="led-unit">{row.unit}</span></div>
      <div className="led-bar" aria-hidden="true">{Array.from({ length: LED_STEPS }, (_, k) => {
        const lit = k < Math.round(row.scale * LED_STEPS), hot = (k + 0.5) / LED_STEPS >= row.limitAt;
        return <i key={k} className={`${lit ? 'lit' : ''} ${hot ? 'hot' : ''}`}/>;
      })}</div>
      <div className="led-foot"><span>{row.over ? t.card.above.toUpperCase() : ''}</span><span>{t.view.limit.toUpperCase()} <b>{row.limit}</b></span></div>
    </div>)}</div>
  </section>;
}

/* ------------------------------------------------------------------ switcher ---- */

function StylePicker({ value, onChange }: { value: ReadoutStyle; onChange: (s: ReadoutStyle) => void }) {
  const { t } = useT();
  return <div className="view-picker">
    <span className="view-picker-label">{t.view.label}</span>
    <ToggleGroup.Root className="segmented view-segments" type="single" value={value} aria-label={t.view.label} dir={t.dir}
      onValueChange={v => { if (isReadoutStyle(v)) onChange(v); }}>
      {readoutStyles.map(({ id, icon: Icon }) => <ToggleGroup.Item key={id} value={id} className="segment" title={t.view.styles[id]}>
        <Icon size={15} aria-hidden="true"/><span>{t.view.styles[id]}</span>
      </ToggleGroup.Item>)}
    </ToggleGroup.Root>
  </div>;
}

type ReadoutsProps = {
  style: ReadoutStyle; onStyle: (s: ReadoutStyle) => void;
  readings: Reading[]; latest?: Reading; previous?: Reading; settings: Settings; now: number;
};

/** The four live readings, drawn in whichever style the user picked. */
export function Readouts({ style, onStyle, readings, latest, previous, settings, now }: ReadoutsProps) {
  const { t } = useT();
  const rows = buildRows(t, settings, latest, previous);
  // A soft glow runs over the readouts each time a new reading lands (not on the first one).
  const [pulse, setPulse] = useState(0);
  const seen = useRef(latest?.timestamp);
  useEffect(() => {
    if (!latest || latest.timestamp === seen.current) return;
    const first = seen.current === undefined;
    seen.current = latest.timestamp;
    if (first || reduced()) return;
    setPulse(p => p + 1);
    const id = setTimeout(() => setPulse(0), 900);
    return () => clearTimeout(id);
  }, [latest?.timestamp]); // eslint-disable-line react-hooks/exhaustive-deps
  return <section className="readouts-wrap" data-tour="readouts">
    <StylePicker value={style} onChange={onStyle}/>
    <div className={`readouts v-${style} ${pulse ? (pulse % 2 ? 'pulse-a' : 'pulse-b') : ''}`} key={style}>
      {style === 'cards' && <CardsView rows={rows} settings={settings}/>}
      {style === 'gauge' && <GaugeView rows={rows}/>}
      {style === 'heatmap' && <HeatView rows={rows} readings={readings} now={now} settings={settings}/>}
      {style === 'tubes' && <TubesView rows={rows}/>}
      {style === 'rings' && <RingsView rows={rows}/>}
      {style === 'radar' && <RadarView rows={rows} previous={previous} settings={settings}/>}
      {style === 'led' && <LedView rows={rows} settings={settings}/>}
      {style === 'twin' && <TwinView latest={latest} settings={settings}/>}
    </div>
  </section>;
}
