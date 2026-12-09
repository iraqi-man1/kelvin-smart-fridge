import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { Activity, BarChart3, CandlestickChart, ChartArea, ChartLine, Clock, type LucideIcon } from 'lucide-react';
import { domainFor, tickLabel, timeTicks } from './Charts';
import { exceeds, fmt, limitFor, metricInfo, metrics, timeFormat, shortTime } from './data';
import { useT } from './i18n';
import type { ChartStyle, Metric, Reading, Settings } from './types';

/** Every way the readings over time can be drawn. "lines" is the original chart (with forecast and comparison). */
export const chartStyles: { id: ChartStyle; icon: LucideIcon }[] = [
  { id: 'lines', icon: ChartLine }, { id: 'area', icon: ChartArea }, { id: 'bars', icon: BarChart3 },
  { id: 'ecg', icon: Activity }, { id: 'candles', icon: CandlestickChart }, { id: 'clock', icon: Clock },
];
export const isChartStyle = (v: unknown): v is ChartStyle => chartStyles.some(s => s.id === v);

export function ChartStylePicker({ value, onChange }: { value: ChartStyle; onChange: (s: ChartStyle) => void }) {
  const { t } = useT();
  return <ToggleGroup.Root className="segmented chart-styles" type="single" value={value} aria-label={t.tview.label} dir={t.dir}
    onValueChange={v => { if (isChartStyle(v)) onChange(v); }}>
    {chartStyles.map(({ id, icon: Icon }) => <ToggleGroup.Item key={id} value={id} className="segment" title={t.tview.styles[id]} aria-label={t.tview.styles[id]}>
      <Icon size={15} aria-hidden="true"/>
    </ToggleGroup.Item>)}
  </ToggleGroup.Root>;
}

// Lighter tones of the series colours, for the dark heartbeat monitor.
const GLOW: Record<Metric, string> = { temperature: '#ff8a4c', humidity: '#5cb4ff', eco2: '#3ddcae', tvoc: '#ff6fa0' };

type Bucket = { t: number; open: number; close: number; lo: number; hi: number; avg: number };

/** Readings grouped into `n` equal slices of time (empty slices are left out). */
function buckets(data: Reading[], metric: Metric, start: number, end: number, n: number): Bucket[] {
  const groups: number[][] = Array.from({ length: n }, () => []);
  for (const r of data) {
    const k = Math.floor((r.timestamp - start) / (end - start) * n);
    if (k >= 0 && k < n) groups[k].push(r[metric]);
  }
  return groups.flatMap((g, k) => g.length
    ? [{ t: start + (k + 0.5) / n * (end - start), open: g[0], close: g.at(-1)!, lo: Math.min(...g), hi: Math.max(...g), avg: g.reduce((a, b) => a + b, 0) / g.length }]
    : []);
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.floor(entry.contentRect.width))));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

type Props = { style: Exclude<ChartStyle, 'lines'>; data: Reading[]; start: number; end: number; settings: Settings };

/** Area, bars, heartbeat and candles: one row per measurement, sharing a time axis and a cursor. */
function Cartesian({ style, data, start, end, settings }: Props) {
  const { t } = useT();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<Reading | null>(null);
  useEffect(() => setHover(null), [end - start]); // eslint-disable-line react-hooks/exhaustive-deps
  const padL = 46, padR = 14, rowH = style === 'ecg' ? 92 : 84, top = 8, bottom = rowH - 10, plotW = width - padL - padR;
  const x = (tm: number) => padL + (tm - start) / (end - start) * plotW;
  const latest = data.at(-1), shown = hover ?? latest ?? null;

  function onMove(event: PointerEvent<HTMLDivElement>) {
    if (!data.length) return;
    const px = event.clientX - ref.current!.getBoundingClientRect().left;
    const target = start + (px - padL) / plotW * (end - start);
    let best = data[0];
    for (const r of data) if (Math.abs(r.timestamp - target) < Math.abs(best.timestamp - target)) best = r;
    setHover(best);
  }

  return <div className={`strip-chart tc tc-${style}`} ref={ref} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
    <div className="strip-cursor" dir={t.dir}>
      <span>{hover ? t.chart.atCursor : t.chart.latest}</span>
      <b className="mono" dir="ltr">{shown ? (end - start <= 32 * 3600000 ? timeFormat(shown.timestamp) : `${new Date(shown.timestamp).getDate()}/${new Date(shown.timestamp).getMonth() + 1} ${shortTime(shown.timestamp)}`) : '—'}</b>
    </div>
    {metrics.map(metric => {
      const info = metricInfo[metric], color = style === 'ecg' ? GLOW[metric] : info.color;
      const domain = domainFor(data.map(r => r[metric]));
      const y = (v: number) => bottom - (v - domain.min) / (domain.max - domain.min) * (bottom - top);
      const limit = limitFor(metric, settings);
      const limitVisible = data.length > 0 && limit >= domain.min && limit <= domain.max;
      const line = data.map((r, i) => `${i ? 'L' : 'M'}${x(r.timestamp).toFixed(1)},${y(r[metric]).toFixed(1)}`).join('');
      const value = shown?.[metric];
      let marks: ReactNode = null;
      if (style === 'area' && data.length > 1) {
        const gid = `${uid}-${metric}`;
        marks = <>
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".5"/><stop offset="1" stopColor={color} stopOpacity=".02"/></linearGradient></defs>
          <path d={`${line}L${x(data.at(-1)!.timestamp).toFixed(1)},${bottom}L${x(data[0].timestamp).toFixed(1)},${bottom}Z`} fill={`url(#${gid})`}/>
          <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round"/>
        </>;
      } else if (style === 'bars') {
        const n = Math.max(8, Math.floor(plotW / 7)), w = plotW / n;
        marks = buckets(data, metric, start, end, n).map(b => <rect key={b.t} x={x(b.t) - w / 2 + 0.5} y={y(b.avg)} width={Math.max(1, w - 1.5)} height={Math.max(1.5, bottom - y(b.avg))} rx="1.5" fill={b.hi >= limit ? 'var(--alert)' : color} opacity={b.hi >= limit ? 1 : 0.85}/>);
      } else if (style === 'candles') {
        const n = Math.max(8, Math.floor(plotW / 13)), w = plotW / n;
        marks = buckets(data, metric, start, end, n).map(b => {
          const c = b.hi >= limit ? 'var(--alert)' : color, up = b.close >= b.open, y1 = y(b.open), y2 = y(b.close);
          return <g key={b.t}>
            <line x1={x(b.t)} x2={x(b.t)} y1={y(b.hi)} y2={y(b.lo)} stroke={c} strokeWidth="1.4"/>
            <rect x={x(b.t) - Math.max(1.5, w / 2 - 1.5)} y={Math.min(y1, y2)} width={Math.max(3, w - 3)} height={Math.max(2, Math.abs(y1 - y2))} rx="1.5" fill={up ? c : 'var(--surface)'} stroke={c} strokeWidth="1.4"/>
          </g>;
        });
      } else if (style === 'ecg' && data.length) {
        const last = data.at(-1)!;
        marks = <>
          <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className="ecg-line"/>
          <circle cx={x(last.timestamp)} cy={y(last[metric])} r="3.5" fill={color} className="ecg-dot"/>
          <circle cx={x(last.timestamp)} cy={y(last[metric])} r="3.5" fill="none" stroke={color} className="ecg-ping"/>
        </>;
      } else if (data.length === 1) marks = <circle cx={x(data[0].timestamp)} cy={y(data[0][metric])} r="4" fill={color}/>;
      return <div className="strip-row" key={metric}>
        <div className="strip-head" dir={t.dir}>
          <span className="strip-name"><i className="swatch" style={{ background: color }}/>{t.metric[metric].name}<small dir="ltr">{info.unit}</small></span>
          <span className="strip-limit">{t.chart.maxLimit} <span className="mono" dir="ltr">{limit}</span></span>
          <b className={`strip-value mono ${value !== undefined && exceeds(metric, value, settings) ? 'over' : ''}`} dir="ltr">{fmt(metric, value)}</b>
        </div>
        <svg width={width} height={rowH} role="img" aria-label={t.chart.aria(t.metric[metric].name)}>
          {domain.ticks.map(tk => <g key={tk}>
            <line className="grid" x1={padL} x2={width - padR} y1={y(tk)} y2={y(tk)}/>
            <text className="tick" x={padL - 8} y={y(tk) + 4} textAnchor="end">{tk}</text>
          </g>)}
          {limitVisible && <line className="limit-line" x1={padL} x2={width - padR} y1={y(limit)} y2={y(limit)}/>}
          {marks}
          {hover && <line className="cursor-line" x1={x(hover.timestamp)} x2={x(hover.timestamp)} y1={0} y2={rowH}/>}
          {hover && <circle cx={x(hover.timestamp)} cy={y(hover[metric])} r="4.5" fill={color} stroke="var(--surface)" strokeWidth="2"/>}
        </svg>
      </div>;
    })}
    <svg className="strip-axis" width={width} height={22} aria-hidden="true">
      {timeTicks(start, end).map(tk => <g key={tk}>
        <line x1={x(tk)} x2={x(tk)} y1={0} y2={5}/>
        <text x={x(tk)} y={17} textAnchor="middle" direction="ltr">{tickLabel(tk, end - start)}</text>
      </g>)}
    </svg>
    {!data.length && <div className="chart-empty" dir={t.dir}>{t.chart.empty}</div>}
  </div>;
}

/** The last 24 hours wound round a clock face: midnight at the top, further from the centre = higher. */
function ClockFaces({ data, end, settings }: Pick<Props, 'data' | 'end' | 'settings'>) {
  const { t } = useT();
  const day = useMemo(() => data.filter(r => r.timestamp >= end - 86400000), [data, end]);
  const cx = 110, cy = 110, r0 = 24, r1 = 88;
  const angle = (tm: number) => { const d = new Date(tm); return (d.getHours() * 60 + d.getMinutes()) / 1440 * 360; };
  const pt = (deg: number, r: number) => [cx + r * Math.sin(deg * Math.PI / 180), cy - r * Math.cos(deg * Math.PI / 180)] as const;
  return <div className="tc tc-clock">
    <div className="clock-grid">{metrics.map(metric => {
      const info = metricInfo[metric], limit = limitFor(metric, settings);
      const vals = day.map(r => r[metric]);
      const lo = vals.length ? Math.min(...vals, limit * 0.6) : 0, hi = Math.max(vals.length ? Math.max(...vals) : 1, limit) * 1.05;
      const rad = (v: number) => r0 + (v - lo) / (hi - lo || 1) * (r1 - r0);
      let prev = -1;
      const path = day.map(r => { const a = angle(r.timestamp), [px, py] = pt(a, rad(r[metric])); const cmd = prev < 0 || a < prev ? 'M' : 'L'; prev = a; return `${cmd}${px.toFixed(1)},${py.toFixed(1)}`; }).join('');
      const last = day.at(-1), over = last !== undefined && exceeds(metric, last[metric], settings);
      const [lx, ly] = last ? pt(angle(last.timestamp), rad(last[metric])) : [cx, cy];
      return <figure className={`clock-card ${over ? 'is-over' : ''}`} key={metric}>
        <figcaption><i className="swatch" style={{ background: info.color }}/>{t.metric[metric].name}</figcaption>
        <svg viewBox="0 0 220 220" role="img" aria-label={t.chart.aria(t.metric[metric].name)}>
          <circle className="clock-ring" cx={cx} cy={cy} r={r0}/><circle className="clock-ring" cx={cx} cy={cy} r={(r0 + r1) / 2}/><circle className="clock-ring" cx={cx} cy={cy} r={r1}/>
          {[0, 3, 6, 9, 12, 15, 18, 21].map(h => { const [x1, y1] = pt(h * 15, r0), [x2, y2] = pt(h * 15, r1 + 4), [tx, ty] = pt(h * 15, r1 + 14);
            return <g key={h}><line className="clock-spoke" x1={x1} y1={y1} x2={x2} y2={y2}/>{h % 6 === 0 && <text className="clock-hour" x={tx} y={ty} textAnchor="middle" dominantBaseline="central">{h}</text>}</g>; })}
          {limit >= lo && limit <= hi && <circle className="clock-limit" cx={cx} cy={cy} r={rad(limit)}/>}
          <path d={path} fill="none" stroke={info.color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round"/>
          {last && <circle cx={lx} cy={ly} r="4.5" fill={over ? 'var(--alert)' : info.color} stroke="var(--surface)" strokeWidth="2"/>}
          <text className={`clock-value mono ${over ? 'over' : ''}`} x={cx} y={cy - 2} textAnchor="middle" dominantBaseline="central">{fmt(metric, last?.[metric])}</text>
          <text className="clock-unit" x={cx} y={cy + 13} textAnchor="middle">{info.unit}</text>
        </svg>
      </figure>;
    })}</div>
    <p className="view-hint">{t.tview.clockNote}</p>
    {!day.length && <div className="chart-empty" dir={t.dir}>{t.chart.empty}</div>}
  </div>;
}

/** The readings over time in one of the creative styles (the "lines" style is StripChart). */
export function TimeChart(props: Props) {
  return props.style === 'clock' ? <ClockFaces {...props}/> : <Cartesian {...props}/>;
}
