import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { Modal, SwitchField } from './ui';
import { useT } from './i18n';
import { navModes, type NavMode } from './types';

/** A tiny drawing of each layout: the shaded part is the menu, the rest is the page. */
function Preview({ mode }: { mode: NavMode }) {
  const nav = 'var(--accent)'; const page = 'var(--line-2)';
  return <svg viewBox="0 0 64 44" width="64" height="44" aria-hidden="true" style={{ direction: 'ltr' }}>
    <rect x="1" y="1" width="62" height="42" rx="4" fill="var(--surface)" stroke="var(--line-2)"/>
    {mode === 'side' && <><rect x="3" y="3" width="15" height="38" rx="2" fill={nav} opacity=".85"/><rect x="21" y="6" width="38" height="5" rx="1" fill={page}/><rect x="21" y="15" width="38" height="22" rx="1" fill={page} opacity=".55"/></>}
    {mode === 'side-end' && <><rect x="46" y="3" width="15" height="38" rx="2" fill={nav} opacity=".85"/><rect x="5" y="6" width="38" height="5" rx="1" fill={page}/><rect x="5" y="15" width="38" height="22" rx="1" fill={page} opacity=".55"/></>}
    {mode === 'rail' && <><rect x="3" y="3" width="7" height="38" rx="2" fill={nav} opacity=".85"/><rect x="14" y="6" width="46" height="5" rx="1" fill={page}/><rect x="14" y="15" width="46" height="22" rx="1" fill={page} opacity=".55"/></>}
    {mode === 'top' && <><rect x="3" y="3" width="58" height="7" rx="2" fill={nav} opacity=".85"/><rect x="5" y="14" width="54" height="5" rx="1" fill={page}/><rect x="5" y="23" width="54" height="16" rx="1" fill={page} opacity=".55"/></>}
    {mode === 'dock' && <><rect x="5" y="6" width="54" height="5" rx="1" fill={page}/><rect x="5" y="15" width="54" height="16" rx="1" fill={page} opacity=".55"/><rect x="16" y="34" width="32" height="7" rx="3.5" fill={nav} opacity=".85"/></>}
  </svg>;
}

export function NavLayoutDialog({ mode, hide, onMode, onHide, onClose }: { mode: NavMode; hide: boolean; onMode: (m: NavMode) => void; onHide: (v: boolean) => void; onClose: () => void }) {
  const { t } = useT();
  const l = t.navLayout;
  return <Modal title={l.title} onClose={onClose}>
    <p className="hint">{l.hint}</p>
    <ToggleGroup.Root type="single" className="nav-modes" value={mode} dir={t.dir} aria-label={l.title} onValueChange={v => { if (v) onMode(v as NavMode); }}>
      {navModes.map(m => <ToggleGroup.Item key={m} value={m} className="nav-mode"><Preview mode={m}/><span>{l.modes[m]}</span></ToggleGroup.Item>)}
    </ToggleGroup.Root>
    <SwitchField checked={hide} onChange={onHide}>{l.autohide}</SwitchField>
    <p className="hint">{l.autohideHint}</p>
  </Modal>;
}
