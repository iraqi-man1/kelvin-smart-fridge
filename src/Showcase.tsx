import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, CircleAlert, Hourglass, Pause, Play, ShieldCheck, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { exceeds, fmt, limitFor, metricInfo, metrics } from './data';
import { forecast } from './forecast';
import { useT } from './i18n';
import { TwinView } from './Twin';
import type { Metric, Reading, Settings } from './types';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ count-up ---- */

/** A number that runs up to its value (from zero the first time, then from the last value). */
export function CountUp({ value, digits = 0, ms = 700 }: { value: number; digits?: number; ms?: number }) {
  const [shown, setShown] = useState(() => reduced() ? value : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (reduced()) { from.current = value; setShown(value); return; }
    const start = performance.now(), a = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms), e = 1 - (1 - k) ** 3, v = a + (value - a) * e;
      from.current = v; setShown(v);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);
  return <>{shown.toFixed(digits)}</>;
}

/* ------------------------------------------------------------ food-risk outlook ---- */

const OUTLOOK_H = 3; // hours looked ahead
type Risk = { metric: Metric; state: 'over' | 'soon' | 'later' | 'safe'; minutes?: number; slope: number };

export function useRisks(readings: Reading[], settings: Settings): Risk[] {
  const last = readings.at(-1);
  return useMemo(() => metrics.map(metric => {
    if (!last) return { metric, state: 'safe', slope: 0 };
    if (exceeds(metric, last[metric], settings)) return { metric, state: 'over', slope: 0 };
    // Fitted to the last 20 minutes only, so a sudden change (a door left open) shows at once.
    const recent = readings.filter(r => r.timestamp >= last.timestamp - 20 * 60000);
    const f = forecast(recent, metric, OUTLOOK_H * 3600000, settings, 180);
    if (!f?.crossesAt) return { metric, state: 'safe', slope: f?.slopePerHour ?? 0 };
    const minutes = Math.max(0, (f.crossesAt - last.timestamp) / 60000);
    return { metric, state: minutes <= 60 ? 'soon' : 'later', minutes, slope: f.slopePerHour };
  }), [readings, settings, last?.timestamp]); // eslint-disable-line react-hooks/exhaustive-deps
}

const etaText = (t: ReturnType<typeof useT>['t'], minutes: number) =>
  minutes < 1 ? t.wow.outlook.underMin : minutes < 90 ? t.wow.outlook.inMin(Math.round(minutes)) : t.wow.outlook.inH((minutes / 60).toFixed(1));

/** When each reading would pass its limit if the recent trend carries on: the "how long is the food safe" view. */
export function Outlook({ readings, settings, big }: { readings: Reading[]; settings: Settings; big?: boolean }) {
  const { t } = useT();
  const o = t.wow.outlook;
  const risks = useRisks(readings, settings);
  const latest = readings.at(-1);
  const worst = risks.find(r => r.state === 'over') ?? [...risks].filter(r => r.minutes !== undefined).sort((a, b) => a.minutes! - b.minutes!)[0];
  const limitText = (m: Metric) => `${limitFor(m, settings)} ${metricInfo[m].unit}`;
  const headline = !worst ? o.allSafe(OUTLOOK_H)
    : worst.state === 'over' ? o.overNow(t.metric[worst.metric].name, limitText(worst.metric))
    : o.passes(t.metric[worst.metric].name, limitText(worst.metric), etaText(t, worst.minutes!));
  const tone = !worst ? 'safe' : worst.state === 'over' || worst.state === 'soon' ? 'danger' : 'watch';
  const Icon = tone === 'safe' ? ShieldCheck : tone === 'danger' ? CircleAlert : Hourglass;

  return <section className={`panel outlook-panel span-all ${tone} ${big ? 'big' : ''}`} data-tour="outlook" aria-labelledby="outlook-title">
    <header className="panel-head"><div><h2 id="outlook-title">{o.title}</h2><p>{o.sub(OUTLOOK_H)}</p></div></header>
    <p className="outlook-headline" aria-live="polite"><Icon size={big ? 30 : 22} aria-hidden="true"/><span>{headline}</span></p>
    <ul className="outlook-list">{risks.map(r => {
      const frac = r.state === 'over' ? 1 : r.minutes === undefined ? 0 : 1 - Math.min(1, r.minutes / (OUTLOOK_H * 60));
      return <li key={r.metric} className={`risk ${r.state}`}>
        <svg className="risk-ring" viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="18" className="risk-track"/>
          {frac > 0 && <circle cx="22" cy="22" r="18" className="risk-fill" pathLength={100} strokeDasharray={`${(frac * 100).toFixed(1)} 100`} />}
        </svg>
        <div>
          <b>{t.metric[r.metric].name} <span className="mono muted" dir="ltr">{fmt(r.metric, latest?.[r.metric])} {metricInfo[r.metric].unit}</span></b>
          <span className="risk-state">{r.state === 'over' ? o.over : r.minutes !== undefined ? o.crosses(limitText(r.metric), etaText(t, r.minutes)) : r.slope < 0 ? o.falling : o.steady}</span>
        </div>
      </li>;
    })}</ul>
    <p className="footnote">{o.note}</p>
  </section>;
}

/* ---------------------------------------------------------------- guided tour ---- */

const TOUR_KEY = 'kelvin-tour-done';
export const tourDone = () => { try { return localStorage.getItem(TOUR_KEY) === '1'; } catch { return true; } };

/** A few steps that point at the main parts of the dashboard. Missing parts are skipped. */
export function Tour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const steps = t.wow.tour.steps;
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  // Only parts that are on screen now (the side menu is hidden on phones, for example).
  const visible = useMemo(() => open ? steps.filter(s => {
    const r = document.querySelector(`[data-tour="${s.target}"]`)?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth;
  }) : [], [open, steps]);
  const step = visible[i];

  const close = () => { try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* private mode */ } setI(0); onClose(); };
  useLayoutEffect(() => {
    if (!step) return;
    const el = document.querySelector(`[data-tour="${step.target}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    const measure = () => setBox(el.getBoundingClientRect());
    measure();
    const id = setInterval(measure, 120); // follows smooth scrolling and layout shifts
    addEventListener('resize', measure);
    return () => { clearInterval(id); removeEventListener('resize', measure); };
  }, [step]);
  useEffect(() => { if (step) next.current?.focus(); }, [step]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !step) return null;

  const pad = 8, below = box ? box.bottom + 220 < innerHeight : true;
  // On <body>, so no parent's stacking or clipping can cut the dimmed backdrop.
  return createPortal(<div className="tour-layer" dir={t.dir}>
    {box && <div className="tour-spot" style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} aria-hidden="true"/>}
    <div className="tour-card" role="dialog" aria-modal="false" aria-labelledby={titleId}
      style={box ? { top: below ? Math.min(innerHeight - 200, box.bottom + pad + 12) : Math.max(12, box.top - pad - 12 - 190) } : undefined}>
      <span className="tour-count mono">{t.wow.tour.count(i + 1, visible.length)}</span>
      <h2 id={titleId}>{step.h}</h2>
      <p>{step.p}</p>
      <div className="tour-actions">
        <button className="button ghost" onClick={close}>{t.wow.tour.skip}</button>
        {i > 0 && <button className="button" onClick={() => setI(i - 1)}>{t.wow.tour.back}</button>}
        <button ref={next} className="button primary" onClick={() => i + 1 < visible.length ? setI(i + 1) : close()}>{i + 1 < visible.length ? t.wow.tour.next : t.wow.tour.done}</button>
      </div>
    </div>
  </div>, document.body);
}

/* ----------------------------------------------------------- presentation mode ---- */

const SLIDES = ['now', 'twin', 'outlook', 'scan'] as const;
type Slide = typeof SLIDES[number];
const SLIDE_MS = 9000;

function Qr({ url, label }: { url: string; label: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#14171c', light: '#ffffff' } }).then(setSrc).catch(() => setSrc('')); }, [url]);
  return src ? <img className="qr" src={src} width={300} height={300} alt={label}/> : <div className="qr"/>;
}

/** Full screen, big type, slides that move on by themselves: for showing the project in a room. */
export function Presentation({ open, onClose, readings, settings, title, extra }: {
  open: boolean; onClose: () => void; readings: Reading[]; settings: Settings; title: string; extra?: ReactNode;
}) {
  const { t } = useT();
  const p = t.wow.present;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const latest = readings.at(-1);
  const slide: Slide = SLIDES[i];
  const go = (d: number) => setI(k => (k + d + SLIDES.length) % SLIDES.length);

  useEffect(() => {
    if (!open) return;
    setI(0); setPlaying(!reduced());
    const back = document.activeElement as HTMLElement | null;
    root.current?.focus();
    document.documentElement.requestFullscreen?.().catch(() => {});
    return () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); back?.focus?.(); };
  }, [open]);
  useEffect(() => {
    if (!open || !playing) return;
    const id = setTimeout(() => go(1), SLIDE_MS);
    return () => clearTimeout(id);
  }, [open, playing, i]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
      const rtl = t.dir === 'rtl';
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(rtl ? -1 : 1);
      else if (e.key === 'ArrowLeft') go(rtl ? 1 : -1);
      else if (e.key === ' ') { e.preventDefault(); setPlaying(v => !v); }
      else return;
    };
    // Leaving full screen with the browser's own Esc closes presentation mode too.
    const fs = () => { if (!document.fullscreenElement) onClose(); };
    addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', fs);
    return () => { removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', fs); };
  }, [open, t.dir]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;

  const url = location.origin;
  const Prev = t.dir === 'rtl' ? ChevronRight : ChevronLeft, Next = t.dir === 'rtl' ? ChevronLeft : ChevronRight;
  return <div className="present" role="dialog" aria-modal="true" aria-label={p.button} ref={root} tabIndex={-1}>
    <header className="present-head">
      <span className="present-brand"><img src="/favicon.svg" alt="" aria-hidden="true"/><b lang="en">{title}</b></span>
      <h2 className="present-title" aria-live="polite">{p.slides[slide]}</h2>
      <button className="icon-button" onClick={onClose} aria-label={p.exit}><X size={22}/></button>
    </header>
    <div className={`present-body s-${slide}`} key={slide}>
      {slide === 'now' && <div className="present-now">{metrics.map(m => {
        const over = latest ? exceeds(m, latest[m], settings) : false;
        return <div key={m} className={`present-num ${over ? 'over' : ''}`} style={{ '--c': metricInfo[m].color } as CSSProperties}>
          <span className="present-label">{t.metric[m].name}</span>
          <strong className="mono" dir="ltr">{latest ? <CountUp value={latest[m]} digits={metricInfo[m].digits}/> : '—'}<small>{metricInfo[m].unit}</small></strong>
          <span className="present-limit">{over ? t.card.above : `${t.card.max} ${limitFor(m, settings)}`}</span>
        </div>;
      })}</div>}
      {slide === 'twin' && <TwinView latest={latest} settings={settings}/>}
      {slide === 'outlook' && <Outlook readings={readings} settings={settings} big/>}
      {slide === 'scan' && <div className="present-scan"><Qr url={url} label={p.scan}/><div><h3>{p.scan}</h3><p className="mono" dir="ltr">{url.replace(/^https?:\/\//, '')}</p></div></div>}
    </div>
    <footer className="present-foot">
      {extra}
      <div className="present-nav">
        <button className="icon-button" onClick={() => go(-1)} aria-label={p.prev}><Prev size={20}/></button>
        <button className="icon-button" onClick={() => setPlaying(v => !v)} aria-label={playing ? p.pause : p.play}>{playing ? <Pause size={18}/> : <Play size={18}/>}</button>
        <span className="present-dots">{SLIDES.map((s, k) => <button key={s} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={p.slides[s]} aria-current={k === i ? 'step' : undefined}>
          {k === i && playing && <i style={{ animationDuration: `${SLIDE_MS}ms` }}/>}</button>)}</span>
        <button className="icon-button" onClick={() => go(1)} aria-label={p.next}><Next size={20}/></button>
      </div>
      <span className="present-hint">{p.hint}</span>
    </footer>
  </div>;
}
