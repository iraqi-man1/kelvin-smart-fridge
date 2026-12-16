import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Activity, Cpu, Database, LayoutDashboard, Mail, Send, Server, Thermometer } from 'lucide-react';
import type { User } from './accountApi';
import { useT } from './i18n';

type Info = {
  hosting?: 'netlify' | 'vercel' | 'local';
  storage?: { kind: string; label: string; readings: number };
  system?: { deviceProtected: boolean; deviceLastSeen: number | null; lastReading: number | null; telegram: boolean; email: boolean; node: string };
};

// When a traced reading reaches each part (seconds after it leaves the sensors).
const STAGE_AT = [0, 0.7, 1.4, 2.1, 2.8];
const stage = (k: number) => ({ '--d': `${STAGE_AT[k]}s` }) as CSSProperties;

function Node({ icon, title, sub, status, ok, id, at }: { icon: ReactNode; title: string; sub: string; status: string; ok: boolean; id: string; at: number }) {
  return <article className={`sys-node sys-${id}`} style={stage(at)}>
    <span className="sys-icon" aria-hidden="true">{icon}</span>
    <h2>{title}</h2>
    <p className="sys-sub">{sub}</p>
    <p className={`sys-status ${ok ? 'ok' : 'off'}`}><i aria-hidden="true"/>{status}</p>
  </article>;
}

/** A connector with dots travelling along it; `back` runs the other way. */
const Link = ({ label, back, vertical, at }: { label: string; back?: boolean; vertical?: boolean; at: number }) =>
  <div className={`sys-link ${back ? 'back' : ''} ${vertical ? 'vertical' : ''}`} aria-hidden="true" style={stage(at)}>
    <span className="sys-line"><i/><i/><i/>{!back && <b className="sys-packet"/>}</span><small>{label}</small>
  </div>;

export function SystemPage({ user, mode, latestTs }: { user: User; mode: 'demo' | 'live'; latestTs?: number }) {
  const { t } = useT();
  const s = t.sys;
  // Each new reading is traced through the diagram: a packet runs from the sensors to the outputs.
  const [trace, setTrace] = useState(0);
  const [step, setStep] = useState(-1);
  const seen = useRef(latestTs);
  useEffect(() => {
    if (latestTs === undefined || latestTs === seen.current) return;
    seen.current = latestTs;
    setTrace(n => n + 1);
  }, [latestTs]);
  useEffect(() => {
    if (!trace) return;
    const ids = STAGE_AT.map((sec, k) => setTimeout(() => setStep(k), sec * 1000));
    ids.push(setTimeout(() => setStep(-1), 5200));
    return () => ids.forEach(clearTimeout);
  }, [trace]);
  const [info, setInfo] = useState<Info>({});
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const load = () => fetch('/api/info').then(r => r.ok ? r.json() : null).then(v => { if (v) setInfo(v); setNow(Date.now()); }).catch(() => {});
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, 10000);
    return () => clearInterval(id);
  }, []);
  const sys = info.system;
  const ago = (ts: number | null | undefined) => ts ? t.ago(Math.max(0, Math.round((now - ts) / 1000))) : null;
  const lastReading = ago(sys?.lastReading);
  const n = s.nodes;

  return <>
    <section className={`panel sys-diagram ${trace ? `tracing t${trace % 2}` : ''}`} aria-label={t.pages.system[0]}>
      <div className="sys-trace">
        <button className="button" onClick={() => setTrace(n => n + 1)}><Activity size={16}/>{t.wow.flow.trace}</button>
        <ol className="sys-trace-steps" aria-label={t.wow.flow.caption}>{t.wow.flow.stages.map((x, k) => <li key={x} className={k === step ? 'on' : k < step ? 'done' : ''}>{x}</li>)}</ol>
      </div>
      <div className="sys-row">
        <Node id="sensors" at={0} icon={<Thermometer size={22}/>} title={n.sensors[0]} sub={n.sensors[1]} ok={Boolean(lastReading)} status={lastReading ? s.live(lastReading) : s.waiting}/>
        <Link label={s.links.wires} at={0}/>
        <Node id="esp32" at={1} icon={<Cpu size={22}/>} title={n.esp32[0]} sub={n.esp32[1]} ok={Boolean(sys?.deviceProtected)} status={sys?.deviceProtected ? s.keyOn : s.keyOff}/>
        <div className="sys-pair"><Link label={s.links.http} at={1}/><Link label={s.links.back} back at={1}/></div>
        <Node id="server" at={2} icon={<Server size={22}/>} title={n.server[0]} sub={info.hosting === 'vercel' ? n.serverCloud[1].replace('Netlify', 'Vercel') : info.hosting === 'netlify' ? n.serverCloud[1] : n.server[1]} ok status={s.running((sys?.node ?? '').replace(/^v(\d+).*/, '$1'))}/>
        <Link label={s.links.sql} at={2}/>
        <Node id="db" at={3} icon={<Database size={22}/>} title={n.db[0]} sub={info.storage?.kind === 'postgres' ? n.db[1] : s.files}
          ok={info.storage?.kind === 'postgres'} status={info.storage ? s.rows(info.storage.readings.toLocaleString('en-US')) : '…'}/>
      </div>
      <div className="sys-branch" aria-hidden="true"><span/></div>
      <div className="sys-outputs">
        <div><Link label={s.links.web} vertical at={3}/><Node id="dash" at={4} icon={<LayoutDashboard size={22}/>} title={n.dash[0]} sub={n.dash[1]} ok status={s.you(t.roles[user.role])}/></div>
        <div><Link label={s.links.bot} vertical at={3}/><Node id="telegram" at={4} icon={<Send size={22}/>} title={n.telegram[0]} sub={n.telegram[1]} ok={Boolean(sys?.telegram)} status={sys?.telegram ? s.on : s.off}/></div>
        <div><Link label={s.links.smtp} vertical at={3}/><Node id="email" at={4} icon={<Mail size={22}/>} title={n.email[0]} sub={n.email[1]} ok={Boolean(sys?.email)} status={sys?.email ? s.on : s.off}/></div>
      </div>
      {mode === 'demo' && <p className="footnote sys-demo">{t.ctl.demoNote}</p>}
    </section>

    <div className="grid">
      <section className="panel span-2">
        <header className="panel-head"><div><h2>{s.stepsTitle}</h2></div></header>
        <ol className="sys-steps">{s.steps.map((step, i) => <li key={i}><span className="step-num mono">{i + 1}</span><p>{step}</p></li>)}</ol>
      </section>
      <section className="panel">
        <header className="panel-head"><div><h2>{s.secTitle}</h2></div></header>
        <ul className="check-list sys-sec">{s.sec.map(x => <li key={x}>{x}</li>)}</ul>
        <h3 className="sub-head">{s.stackTitle}</h3>
        <div className="sys-stack" dir="ltr">{['ESP32 · Arduino', 'DHT11', 'CCS811', 'SSD1306 OLED', 'Node.js', 'React', 'TypeScript', 'Vite', 'Supabase', 'PostgreSQL', 'Telegram Bot API', 'Gmail SMTP'].map(x => <span key={x} className="tag">{x}</span>)}</div>
      </section>
    </div>
  </>;
}
