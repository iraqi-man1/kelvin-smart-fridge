import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { DoorOpen, Skull, Square, Zap } from 'lucide-react';
import { exceeds, metrics } from './data';
import { useT } from './i18n';
import type { Metric, Reading, Settings } from './types';

/**
 * Demo only: plays a fault out in about half a minute, one made-up reading a second, so the
 * whole chain can be shown live: the readouts climb, the alert fires, the phone buzzes,
 * then everything settles back to normal.
 */
export type Fault = 'door' | 'spoil';
export const faults: { id: Fault; icon: typeof DoorOpen }[] = [{ id: 'door', icon: DoorOpen }, { id: 'spoil', icon: Skull }];

// How far each reading moves at the peak of the fault.
const DELTA: Record<Fault, Record<Metric, number>> = {
  door: { temperature: 16, humidity: 32, eco2: 150, tvoc: 20 },
  spoil: { temperature: 1, humidity: 4, eco2: 1000, tvoc: 600 },
};
// Seconds spent rising, holding at the peak, and recovering.
const RISE = 14, HOLD = 8, FALL = 10;
export const SIM_STEPS = RISE + HOLD + FALL;
const smooth = (x: number) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const envelope = (i: number) => i < RISE ? smooth(i / RISE) : i < RISE + HOLD ? 1 : smooth(1 - (i - RISE - HOLD) / FALL);
export type SimPhase = 'rise' | 'hold' | 'recover';
const phaseOf = (i: number): SimPhase => i < RISE ? 'rise' : i < RISE + HOLD ? 'hold' : 'recover';

export type SimRun = { fault: Fault; step: number; phase: SimPhase; crossed: boolean };

export function useFaultSim({ setDemo, settings, onCross, onDone }: {
  setDemo: Dispatch<SetStateAction<Reading[]>>; settings: Settings;
  onCross: (r: Reading) => void; onDone: (stopped: boolean) => void;
}) {
  const [run, setRun] = useState<SimRun | null>(null);
  const base = useRef<Reading | null>(null);
  const live = useRef({ settings, onCross, onDone });
  live.current = { settings, onCross, onDone };

  const at = (fault: Fault, step: number): Reading => {
    const b = base.current!, k = envelope(step), d = DELTA[fault], ts = Date.now();
    // Whole numbers, like the DHT11 and CCS811 report.
    return {
      ...b, id: `demo-sim-${ts}`, timestamp: ts,
      temperature: Math.round(b.temperature + d.temperature * k), humidity: Math.min(100, Math.round(b.humidity + d.humidity * k)),
      eco2: Math.round(b.eco2 + d.eco2 * k), tvoc: Math.round(b.tvoc + d.tvoc * k),
    };
  };

  useEffect(() => {
    if (!run) return;
    const id = setTimeout(() => {
      const step = run.step + 1, r = at(run.fault, step);
      setDemo(p => [...p, r].slice(-2000));
      let crossed = run.crossed;
      if (!crossed && metrics.some(m => exceeds(m, r[m], live.current.settings))) { crossed = true; live.current.onCross(r); }
      if (step >= SIM_STEPS) { setRun(null); live.current.onDone(false); }
      else setRun({ ...run, step, phase: phaseOf(step), crossed });
    }, 1000);
    return () => clearTimeout(id);
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    run,
    start(fault: Fault, last: Reading) { base.current = last; setRun({ fault, step: 0, phase: 'rise', crossed: false }); },
    /** Stops at once and puts one normal reading back, so the readouts do not stay over the limit. */
    stop() {
      if (!run) return;
      setRun(null);
      setDemo(p => [...p, at(run.fault, SIM_STEPS)].slice(-2000));
      live.current.onDone(true);
    },
  };
}

/** The buttons that start a fault, or the progress of the one running. */
export function SimPanel({ run, onStart, onStop }: { run: SimRun | null; onStart: (f: Fault) => void; onStop: () => void }) {
  const { t } = useT();
  const s = t.wow.sim;
  if (run) {
    const pct = Math.round(run.step / SIM_STEPS * 100);
    return <div role="group" className={`sim-panel running ${run.phase}`} aria-label={s.title}>
      <span className="sim-icon" aria-hidden="true"><Zap size={18}/></span>
      <div className="sim-body">
        <b>{s.running(s[run.fault])}</b>
        <span className="sim-phase" aria-live="polite">{s.phase[run.phase]}{run.crossed ? ` · ${s.crossed}` : ''}</span>
        <span className="sim-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={s.progress}><i style={{ width: `${pct}%` }}/></span>
      </div>
      <button className="button" onClick={onStop}><Square size={14}/>{s.stop}</button>
    </div>;
  }
  return <div role="group" className="sim-panel" aria-label={s.title}>
    <span className="sim-icon" aria-hidden="true"><Zap size={18}/></span>
    <div className="sim-body"><b>{s.title}</b><span className="muted">{s.note}</span></div>
    <div className="sim-actions">{faults.map(({ id, icon: Icon }) =>
      <button key={id} className="button sim-start" onClick={() => onStart(id)} title={s[`${id}Desc`]}><Icon size={16}/>{s[id]}</button>)}</div>
  </div>;
}
