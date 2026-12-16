import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { Bell, BookOpen, ChevronDown, Cpu, LayoutGrid, LifeBuoy, List, MonitorSmartphone, PlugZap, Send, ShieldCheck, Users, Workflow, Zap, CircleHelp, ScrollText } from 'lucide-react';
import { useT } from './i18n';
import type { Page } from './types';

type Icon = ComponentType<{ size?: number }>;
type Group = { id: 'monitor' | 'device' | 'admin' | 'help'; icon: Icon; items: [Page, Icon][] };

const KEY = 'kelvin-nav-open';
const readOpen = (): string[] | null => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return Array.isArray(v) ? v : null; } catch { return null; } };

/**
 * The side menu as a tree: each group opens to show its pages on a branch line.
 * The group holding the current page always stays open; the rest remember their state.
 */
export function SideNav({ page, admin, unread, onGo, flat, magnify }: { page: Page; admin: boolean; unread: number; onGo: (p: Page) => void; flat?: boolean; magnify?: boolean }) {
  const { t } = useT();
  const box = useRef<HTMLElement>(null);
  const groups: Group[] = [
    { id: 'monitor', icon: LayoutGrid, items: [['overview', LayoutGrid], ['energy', Zap], ['sensors', Cpu], ['history', List], ['alerts', Bell]] },
    { id: 'device', icon: MonitorSmartphone, items: [['connect', PlugZap]] },
    ...(admin ? [{ id: 'admin', icon: ShieldCheck, items: [['users', Users], ['telegram', Send], ['audit', ScrollText]] } as Group] : []),
    { id: 'help', icon: CircleHelp, items: [['system', Workflow], ['guide', BookOpen], ['support', LifeBuoy]] },
  ];
  const holding = groups.find(g => g.items.some(([id]) => id === page))?.id;
  const [open, setOpen] = useState<string[]>(() => readOpen() ?? ['monitor']);
  // Arriving on a page (from a button elsewhere) opens its group.
  useEffect(() => { if (holding && !open.includes(holding)) setOpen(o => [...o, holding]); }, [holding]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(open)); } catch { /* private mode: just not remembered */ } }, [open]);

  const toggle = (id: string) => setOpen(o => o.includes(id) ? o.filter(x => x !== id) : [...o, id]);

  // Flat layouts (rail, top bar, dock): one pill glides to the current page instead of each item lighting up on its own.
  const placePill = () => {
    const el = box.current; if (!el || !flat) return;
    const on = el.querySelector<HTMLElement>('.nav-flat[aria-current="page"]');
    if (!on) { el.style.setProperty('--pill-o', '0'); return; }
    el.style.setProperty('--pill-x', `${on.offsetLeft}px`); el.style.setProperty('--pill-y', `${on.offsetTop}px`);
    el.style.setProperty('--pill-w', `${on.offsetWidth}px`); el.style.setProperty('--pill-h', `${on.offsetHeight}px`);
    el.style.setProperty('--pill-o', '1');
  };
  useLayoutEffect(placePill, [page, flat, t]); // eslint-disable-line react-hooks/exhaustive-deps
  // The nav changes size when the layout changes (column, bar, dock), so re-measure whenever it does.
  useEffect(() => { const el = box.current; if (!flat || !el) return; const ro = new ResizeObserver(placePill); ro.observe(el); return () => ro.disconnect(); }, [flat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dock magnification: icons swell towards the pointer, like a macOS dock.
  const swell = (e: React.PointerEvent) => {
    const el = box.current; if (!el || !magnify || e.pointerType !== 'mouse') return;
    el.querySelectorAll<HTMLElement>('.nav-flat').forEach(b => {
      const r = b.getBoundingClientRect(); const d = Math.abs(e.clientX - (r.left + r.width / 2));
      b.style.setProperty('--swell', String(1 + 0.55 * Math.max(0, 1 - d / 110) ** 2));
    });
  };
  const rest = () => box.current?.querySelectorAll<HTMLElement>('.nav-flat').forEach(b => b.style.removeProperty('--swell'));

  if (flat) return <nav ref={box} className={`side-nav nav-flat-wrap ${magnify ? 'magnify' : ''}`} aria-label={t.navGroups.label} onPointerMove={swell} onPointerLeave={rest}>
    <span className="nav-pill" aria-hidden="true"/>
    {groups.map((g, gi) => <div key={g.id} className="nav-flat-group" role="group" aria-label={t.navGroups[g.id]} data-first={gi === 0 || undefined}>{g.items.map(([id, Icon]) => <button key={id} onClick={() => onGo(id)} className={`nav-flat ${page === id ? 'active' : ''}`} aria-current={page === id ? 'page' : undefined} aria-label={id === 'alerts' && unread > 0 ? `${t.nav[id]}, ${t.a11y.unread(unread)}` : t.nav[id]} title={t.nav[id]}>
      <Icon size={18}/><span>{t.nav[id]}</span>{id === 'alerts' && unread > 0 && <NavCount n={unread}/>}
    </button>)}</div>)}
  </nav>;

  return <nav ref={box} className="side-nav" aria-label={t.navGroups.label}>{groups.map(g => {
    const isOpen = open.includes(g.id);
    const count = g.items.some(([id]) => id === 'alerts') ? unread : 0;
    return <div key={g.id} className={`nav-tree ${isOpen ? 'open' : ''} ${holding === g.id ? 'holding' : ''}`}>
      <button className="nav-item nav-head" aria-expanded={isOpen} aria-controls={`nav-${g.id}`} onClick={() => toggle(g.id)}>
        <g.icon size={18}/><span>{t.navGroups[g.id]}</span>
        {!isOpen && count > 0 && <NavCount n={count}/>}
        <ChevronDown size={16} className="nav-chevron"/>
      </button>
      <ul id={`nav-${g.id}`} className="nav-branch" hidden={!isOpen}>{g.items.map(([id, Icon]) => <li key={id}>
        <button onClick={() => onGo(id)} className={`nav-item nav-sub ${page === id ? 'active' : ''}`} aria-current={page === id ? 'page' : undefined}>
          <Icon size={16}/><span>{t.nav[id]}</span>{id === 'alerts' && unread > 0 && <NavCount n={unread}/>}
        </button>
      </li>)}</ul>
    </div>;
  })}</nav>;
}

/** The unread badge: screen readers hear "Alerts, 1 unread", not "Alerts1". */
function NavCount({ n }: { n: number }) {
  const { t } = useT();
  return <span className="nav-count"><span aria-hidden="true">{n}</span><span className="sr-only">, {t.a11y.unread(n)}</span></span>;
}
