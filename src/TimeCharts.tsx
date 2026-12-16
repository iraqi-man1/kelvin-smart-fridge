import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { AudioLines, Barcode, Building2, ChartLine, Circle, Sun, Waves, type LucideIcon } from 'lucide-react';
import { domainFor, tickLabel, timeTicks } from './Charts';
import { exceeds, fmt, limitFor, metricInfo, metrics, timeFormat, shortTime } from './data';
import { useT } from './i18n';
import type { ChartStyle, Metric, Reading, Settings } from './types';

/** Every way the readings over time can be drawn. "lines" is the original chart (with forecast and comparison). */
export const chartStyles: { id: ChartStyle; icon: LucideIcon }[] = [
  { id: 'lines', icon: ChartLine }, { id: 'stripes', icon: Barcode }, { id: 'skyline', icon: Building2 }, { id: 'ocean', icon: Waves },
  { id: 'equalizer', icon: AudioLines }, { id: 'bubbles', icon: Circle }, { id: 'burst', icon: Sun },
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

/** Cool to warm, for the stripes (blue = lowest in the period, red = highest). */
const RAMP = ['#2c7bb6', '#7fb8d8', '#e6f2c8', '#fdc772', '#e8683f', '#c4151c'];
function ramp(f: number) {
  const x = Math.min(0.9999, Math.max(0, f)) * (RAMP.length - 1), i = Math.floor(x);
  return `color-mix(in srgb, ${RAMP[i + 1]} ${((x - i) * 100).toFixed(0)}%, ${RAMP[i]})`;
}
/** A steady pseudo-random 0–1 for a building window, so the skyline does not flicker between renders. */
const hash = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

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


const ROW_H: Record<string, number> = { stripes: 60, skyline: 104, ocean: 88, equalizer: 92, bubbles: 88 };

/** Stripes, skyline, ocean, equalizer and bubbles: one row per measurement, sharing a time axis and a cursor. */
function Cartesian({ style, data, start, end, settings }: Props) {
  const { t } = useT();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<Reading | null>(null);
  useEffect(() => setHover(null), [end - start]); // eslint-disable-line react-hooks/exhaustive-deps
  const padL = 46, padR = 14, rowH = ROW_H[style] ?? 88, top = 8, bottom = rowH - 10, plotW = width - padL - padR;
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
      const info = metricInfo[metric], color = info.color;
      const domain = domainFor(data.map(r => r[metric]));
      const span = domain.max - domain.min || 1;
      const norm = (v: number) => Math.min(1, Math.max(0, (v - domain.min) / span));
      const y = (v: number) => bottom - norm(v) * (bottom - top);
      const limit = limitFor(metric, settings);
      const limitVisible = data.length > 0 && limit >= domain.min && limit <= domain.max && style !== 'stripes';
      const value = shown?.[metric];
      const gid = `${uid}-${metric}`;
      let marks: ReactNode = null;

      if (style === 'stripes') {
        const n = Math.max(20, Math.floor(plotW / 4)), w = plotW / n;
        marks = buckets(data, metric, start, end, n).map(b => <g key={b.t}>
          <rect x={x(b.t) - w / 2} y={top} width={w + 0.6} height={bottom - top} fill={ramp(norm(b.avg))}/>
          {b.hi >= limit && <path d={`M${x(b.t) - 3},${top - 6}h6l-3,5z`} fill="var(--alert)"/>}
        </g>);
      } else if (style === 'skyline') {
        const n = Math.max(10, Math.floor(plotW / 15)), w = plotW / n;
        const sky = buckets(data, metric, start, end, n);
        marks = <>
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--sky-top)' }}/><stop offset="1" style={{ stopColor: 'var(--sky-bottom)' }}/></linearGradient></defs>
          <rect x={padL} y={0} width={plotW} height={bottom + 4} rx="6" fill={`url(#${gid})`}/>
          {Array.from({ length: Math.floor(plotW / 55) }, (_, k) => <circle key={k} className="star" cx={padL + hash(k, 1) * plotW} cy={4 + hash(k, 2) * (bottom - top) * 0.45} r={0.6 + hash(k, 3) * 0.8} style={{ fill: 'var(--sky-star)', animationDelay: `${(hash(k, 4) * 3).toFixed(2)}s` }}/>)}
          {sky.map((b, k) => {
            const h = 10 + norm(b.avg) * (bottom - top - 12), over = b.hi >= limit, bx = x(b.t) - w / 2 + 1, bw = Math.max(5, w - 2), rows = Math.floor((h - 3) / 6);
            return <g key={b.t}>
              <rect x={bx} y={bottom - h} width={bw} height={h} strokeWidth=".6" style={{ fill: over ? 'var(--sky-over)' : `color-mix(in srgb, ${color} var(--sky-mix), var(--sky-base))`, stroke: over ? 'var(--sky-over-line)' : `color-mix(in srgb, ${color} var(--sky-mix-line), var(--sky-base))` }}/>
              {Array.from({ length: rows }, (_, r) => [0, 1].map(c => hash(k * 7 + c, r) < 0.3 + 0.6 * norm(b.avg)
                ? <rect key={`${r}-${c}`} x={bx + 1.5 + c * ((bw - 3) / 2)} y={bottom - h + 3 + r * 6} width={Math.max(1.4, (bw - 3) / 2 - 1.2)} height="3" opacity=".92" style={{ fill: over ? 'var(--sky-over-window)' : 'var(--sky-window)' }}/> : null))}
              {over && <circle className="beacon" cx={bx + bw / 2} cy={bottom - h - 3} r="2" style={{ fill: 'var(--sky-over-line)' }}/>}
            </g>;
          })}
        </>;
      } else if (style === 'ocean' && data.length > 1) {
        const line = data.map((r, i) => `${i ? 'L' : 'M'}${x(r.timestamp).toFixed(1)},${y(r[metric]).toFixed(1)}`).join('');
        const last = data.at(-1)!;
        marks = <>
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".7"/><stop offset="1" stopColor={color} stopOpacity=".12"/></linearGradient></defs>
          <path d={`${line}L${x(last.timestamp).toFixed(1)},${bottom}L${x(data[0].timestamp).toFixed(1)},${bottom}Z`} fill={`url(#${gid})`}/>
          <path className="sea-foam" d={line} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"/>
          <path className="sea-foam slow" d={line} fill="none" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" transform="translate(0 4)"/>
          <g className="buoy" style={{ transform: `translate(${x(last.timestamp)}px, ${y(last[metric])}px)` }}><g className="bob"><circle r="5.5" fill="#fff" stroke={color} strokeWidth="2.5"/><path d="M0,-5.5V-12" stroke={color} strokeWidth="1.6"/><path d="M0,-12l5,2.2l-5,2.2z" fill="var(--alert)"/></g></g>
        </>;
      } else if (style === 'equalizer') {
        const n = Math.max(10, Math.floor(plotW / 9)), w = plotW / n, step = 5.5, count = Math.floor((bottom - top) / step);
        const limitSeg = limit >= domain.min && limit <= domain.max ? norm(limit) * count : count + 1;
        marks = <>
          <defs><pattern id={gid} width={w} height={step} patternUnits="userSpaceOnUse" x={padL} y={top}><rect x="1" y="1" width={Math.max(2, w - 2)} height={step - 1.8} rx="1" fill="var(--track)"/></pattern></defs>
          <rect x={padL} y={top} width={plotW} height={count * step} fill={`url(#${gid})`}/>
          {buckets(data, metric, start, end, n).map(b => {
            const lit = Math.max(1, Math.round(norm(b.avg) * count)), peak = Math.max(1, Math.round(norm(b.hi) * count)), cx = x(b.t) - w / 2;
            return <g key={b.t}>
              {Array.from({ length: lit }, (_, k) => <rect key={k} x={cx + 1} y={top + (count - 1 - k) * step + 1} width={Math.max(2, w - 2)} height={step - 1.8} rx="1" fill={k >= limitSeg ? 'var(--alert)' : color}/>)}
              {peak > lit && <rect x={cx + 1} y={top + (count - peak) * step + 1} width={Math.max(2, w - 2)} height={step - 1.8} rx="1" fill={peak > limitSeg ? 'var(--alert)' : color} opacity=".55"/>}
            </g>;
          })}
        </>;
      } else if (style === 'bubbles') {
        const n = Math.max(8, Math.floor(plotW / 17));
        marks = buckets(data, metric, start, end, n).map((b, k) => {
          const over = b.hi >= limit, c = over ? 'var(--alert)' : color;
          return <circle key={b.t} className={`bubble-dot${over ? ' over' : ''}`} cx={x(b.t)} cy={y(b.avg)} r={3 + norm(b.avg) * 8} fill={c} fillOpacity=".38" stroke={c} strokeWidth="1.5" style={{ animationDelay: `${(k % 9) * -0.4}s` }}/>;
        });
      }
      const gridded = style !== 'stripes' && style !== 'skyline' && style !== 'equalizer';
      return <div className="strip-row" key={metric}>
        <div className="strip-head" dir={t.dir}>
          <span className="strip-name"><i className="swatch" style={{ background: color }}/>{t.metric[metric].name}<small dir="ltr">{info.unit}</small></span>
          <span className="strip-limit">{t.chart.maxLimit} <span className="mono" dir="ltr">{limit}</span></span>
          <b className={`strip-value mono ${value !== undefined && exceeds(metric, value, settings) ? 'over' : ''}`} dir="ltr">{fmt(metric, value)}</b>
        </div>
        <svg width={width} height={rowH} role="img" aria-label={t.chart.aria(t.metric[metric].name)}>
          {domain.ticks.map(tk => <g key={tk}>
            {gridded && <line className="grid" x1={padL} x2={width - padR} y1={y(tk)} y2={y(tk)}/>}
            {style !== 'stripes' && <text className="tick" x={padL - 8} y={y(tk) + 4} textAnchor="end">{tk}</text>}
          </g>)}
          {marks}
          {limitVisible && <line className="limit-line" x1={padL} x2={width - padR} y1={y(limit)} y2={y(limit)}/>}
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
    <p className="view-hint">{t.tview.hints[style]}</p>
    {!data.length && <div className="chart-empty" dir={t.dir}>{t.chart.empty}</div>}
  </div>;
}

/** The last 24 hours as rays round a sun: midnight at the top, a longer ray = a higher reading. */
function Sunburst({ data, end, settings }: Pick<Props, 'data' | 'end' | 'settings'>) {
  const { t } = useT();
  const day = useMemo(() => data.filter(r => r.timestamp >= end - 86400000), [data, end]);
  const cx = 110, cy = 110, r0 = 26, r1 = 90, n = 96;
  const pt = (deg: number, r: number) => [cx + r * Math.sin(deg * Math.PI / 180), cy - r * Math.cos(deg * Math.PI / 180)] as const;
  return <div className="tc tc-burst">
    <div className="clock-grid">{metrics.map(metric => {
      const info = metricInfo[metric], limit = limitFor(metric, settings);
      const vals = day.map(r => r[metric]);
      const lo = vals.length ? Math.min(...vals, limit * 0.6) : 0, hi = Math.max(vals.length ? Math.max(...vals) : 1, limit) * 1.05;
      const rad = (v: number) => r0 + (v - lo) / (hi - lo || 1) * (r1 - r0);
      const groups: Reading[][] = Array.from({ length: n }, () => []);
      for (const r of day) { const d = new Date(r.timestamp); groups[Math.min(n - 1, Math.floor((d.getHours() * 60 + d.getMinutes()) / 1440 * n))].push(r); }
      const last = day.at(-1), over = last !== undefined && exceeds(metric, last[metric], settings);
      return <figure className={`clock-card ${over ? 'is-over' : ''}`} key={metric}>
        <figcaption><i className="swatch" style={{ background: info.color }}/>{t.metric[metric].name}</figcaption>
        <svg viewBox="0 0 220 220" role="img" aria-label={t.chart.aria(t.metric[metric].name)}>
          <circle className="clock-ring" cx={cx} cy={cy} r={r0}/><circle className="clock-ring" cx={cx} cy={cy} r={r1}/>
          {[0, 6, 12, 18].map(h => { const [tx, ty] = pt(h * 15, r1 + 13); return <text key={h} className="clock-hour" x={tx} y={ty} textAnchor="middle" dominantBaseline="central">{h}</text>; })}
          {groups.map((g, k) => {
            if (!g.length) return null;
            const avg = g.reduce((a, r) => a + r[metric], 0) / g.length, top = Math.max(...g.map(r => r[metric])), a = (k + 0.5) / n * 360;
            const [x1, y1] = pt(a, r0), [x2, y2] = pt(a, rad(avg)), c = top >= limit ? 'var(--alert)' : info.color;
            return <line key={k} className="ray" x1={x1} y1={y1} x2={x2} y2={y2} stroke={c} style={{ animationDelay: `${(k * 0.012).toFixed(2)}s` }}/>;
          })}
          {limit >= lo && limit <= hi && <circle className="clock-limit" cx={cx} cy={cy} r={rad(limit)}/>}
          <text className={`clock-value mono ${over ? 'over' : ''}`} x={cx} y={cy - 2} textAnchor="middle" dominantBaseline="central">{fmt(metric, last?.[metric])}</text>
          <text className="clock-unit" x={cx} y={cy + 13} textAnchor="middle">{info.unit}</text>
        </svg>
      </figure>;
    })}</div>
    <p className="view-hint">{t.tview.hints.burst}</p>
    {!day.length && <div className="chart-empty" dir={t.dir}>{t.chart.empty}</div>}
  </div>;
}

/** The readings over time in one of the creative styles (the "lines" style is StripChart). */
export function TimeChart(props: Props) {
  return props.style === 'burst' ? <Sunburst {...props}/> : <Cartesian {...props}/>;
}
