import { useId, type CSSProperties } from 'react';
import { fmt, limitFor, metricInfo, metrics } from './data';
import { useT } from './i18n';
import type { Metric, Reading, Settings } from './types';

/**
 * A digital twin: a cut-away fridge drawn from the latest reading. The air inside goes from
 * icy blue to warm orange (red past the limit), frost forms on the walls while it is cold,
 * droplets bead up as the humidity climbs, and a haze rises from the food with the gas readings.
 */
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
const rgb = (c: number[]) => `rgb(${c.join(',')})`;
const COLD = [196, 226, 255], MILD = [214, 240, 228], WARM = [255, 214, 165], HOT = [255, 150, 140];

/** 0 = far below the limit (20 °C under), 1 = at the limit. */
export function warmth(temp: number, limit: number) { return clamp01((temp - (limit - 20)) / 20); }

function airColour(k: number, over: boolean) {
  if (over) return rgb(HOT);
  return rgb(k < 0.5 ? mix(COLD, MILD, k * 2) : mix(MILD, WARM, (k - 0.5) * 2));
}

// Droplet spots on the walls, filled in order as the humidity rises.
const DROPS = [[62, 70], [250, 96], [70, 150], [244, 172], [58, 214], [256, 232], [80, 104], [236, 136], [66, 248], [248, 204], [90, 182], [228, 74]];
// Frost crystals along the top and the corners.
const FROST = [[60, 56], [96, 54], [134, 57], [176, 55], [216, 56], [252, 58], [56, 92], [262, 90], [58, 266], [260, 264]];

export function TwinView({ latest, settings }: { latest?: Reading; settings: Settings }) {
  const { t } = useT();
  const w = t.wow.twin;
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const v = (m: Metric) => latest?.[m] ?? 0;
  const ratio = (m: Metric) => v(m) / limitFor(m, settings);
  const over = (m: Metric) => latest !== undefined && v(m) > limitFor(m, settings);
  const k = warmth(v('temperature'), limitFor('temperature', settings));
  const frost = clamp01(1 - k * 1.6);
  const drops = Math.round(clamp01((ratio('humidity') - 0.5) / 0.5) * DROPS.length);
  const gas = clamp01((Math.max(ratio('eco2'), ratio('tvoc')) - 0.35) / 0.65);
  const gasOver = over('eco2') || over('tvoc');
  const air = airColour(k, over('temperature'));
  const label = metrics.map(m => `${t.metric[m].name} ${fmt(m, latest?.[m])} ${metricInfo[m].unit}`).join(', ');

  return <section className="twin-panel span-all">
    <div className="twin-stage">
      <svg className="twin-svg" viewBox="0 0 320 330" role="img" aria-label={`${w.title}: ${label}`}
        style={{ '--air': air, '--gas': gas.toFixed(2), '--frost': frost.toFixed(2) } as CSSProperties}>
        <defs>
          <linearGradient id={`${id}-air`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={air} stopOpacity=".95"/><stop offset="1" stopColor={air} stopOpacity=".55"/>
          </linearGradient>
          <radialGradient id={`${id}-gas`} cx=".5" cy="1" r=".8">
            <stop offset="0" stopColor={gasOver ? '#b7d64a' : '#9ccf7a'} stopOpacity=".85"/><stop offset="1" stopColor="#9ccf7a" stopOpacity="0"/>
          </radialGradient>
          <clipPath id={`${id}-in`}><rect x="44" y="42" width="232" height="242" rx="10"/></clipPath>
        </defs>
        {/* Cabinet */}
        <rect className="twin-body" x="30" y="20" width="260" height="290" rx="22"/>
        <rect className="twin-inner" x="44" y="42" width="232" height="242" rx="10" fill={`url(#${id}-air)`}/>
        <g clipPath={`url(#${id}-in)`}>
          {/* Air currents */}
          <g className="twin-air">{[90, 150, 210].map((y, i) => <path key={y} d={`M44,${y} q58,-14 116,0 t116,0`} style={{ animationDelay: `${i * -1.3}s` }}/>)}</g>
          {/* Shelves and food */}
          <g className="twin-shelf"><rect x="44" y="128" width="232" height="5"/><rect x="44" y="204" width="232" height="5"/></g>
          <g className="twin-food">
            <rect x="70" y="84" width="22" height="44" rx="6" fill="#74b9ff"/><rect x="76" y="76" width="10" height="10" rx="2" fill="#4a90d9"/>
            <rect x="104" y="98" width="46" height="30" rx="5" fill="#ffd166"/>
            <circle cx="186" cy="116" r="12" fill="#e85d5d"/><circle cx="208" cy="118" r="10" fill="#f08c4a"/>
            <rect x="228" y="92" width="30" height="36" rx="4" fill="#f6f0e4"/>
            <ellipse cx="96" cy="194" rx="30" ry="10" fill="#8bc48a"/><ellipse cx="96" cy="188" rx="22" ry="8" fill="#a9d6a2"/>
            <rect x="150" y="172" width="40" height="32" rx="6" fill="#c9a27e"/>
            <rect x="210" y="160" width="18" height="44" rx="5" fill="#9ad0c2"/><rect x="236" y="168" width="18" height="36" rx="5" fill="#f4a3b5"/>
            <rect x="70" y="250" width="80" height="30" rx="8" fill="#b2e08a" opacity=".8"/>
            <rect x="170" y="246" width="80" height="34" rx="8" fill="#f7c59f" opacity=".8"/>
          </g>
          {/* Gas haze rising from the food */}
          <g className={`twin-gas ${gasOver ? 'over' : ''}`} style={{ opacity: gas }}>
            <rect x="44" y="42" width="232" height="242" fill={gasOver ? '#a8c94a' : '#9ccf7a'} opacity=".28"/>
            <ellipse cx="110" cy="270" rx="120" ry="90" fill={`url(#${id}-gas)`}/>
            <ellipse cx="220" cy="250" rx="110" ry="80" fill={`url(#${id}-gas)`}/>
            {[96, 150, 206, 236].map((x, i) => <circle key={x} className="twin-bubble" cx={x} cy="270" r={3 + (i % 2) * 2} style={{ animationDelay: `${i * .7}s` }}/>)}
          </g>
          {/* Frost */}
          <g className="twin-frost" style={{ opacity: frost }}>
            <rect x="44" y="42" width="232" height="10" fill="#fff" opacity=".7"/>
            {FROST.map(([x, y]) => <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
              <path d="M-6,0H6M0,-6V6M-4,-4L4,4M-4,4L4,-4"/>
            </g>)}
          </g>
          {/* Condensation */}
          <g className="twin-drops">{DROPS.slice(0, drops).map(([x, y], i) =>
            <path key={i} className="twin-drop" d={`M${x},${y - 5} q4,6 0,9 q-4,-3 0,-9z`} style={{ animationDelay: `${i * .45}s` }}/>)}</g>
        </g>
        {/* Door seal, handle, and the sensor module on the back wall */}
        <rect className="twin-seal" x="44" y="42" width="232" height="242" rx="10"/>
        <rect className="twin-handle" x="296" y="110" width="8" height="84" rx="4"/>
        <g className="twin-sensor">
          <rect x="222" y="50" width="46" height="22" rx="4"/>
          <circle className="twin-led" cx="231" cy="61" r="3"/>
          <text x="251" y="64" textAnchor="middle">ESP32</text>
        </g>
        <rect className="twin-foot" x="56" y="308" width="30" height="10" rx="3"/><rect className="twin-foot" x="234" y="308" width="30" height="10" rx="3"/>
      </svg>
      <ul className="twin-legend">
        {metrics.map(m => <li key={m} className={over(m) ? 'over' : ''}>
          <span className="swatch" style={{ background: metricInfo[m].color }}/>
          <span>{t.metric[m].name}</span>
          <b className="mono" dir="ltr">{fmt(m, latest?.[m])} <small>{metricInfo[m].unit}</small></b>
          <span className="twin-effect">{w.effect[m]}</span>
        </li>)}
      </ul>
    </div>
    <p className="twin-hint">{w.hint}</p>
  </section>;
}
