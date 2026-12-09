import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

type VTDoc = Document & { startViewTransition?: (cb: () => void) => unknown };

/**
 * Runs a state change inside a View Transition, so the old and new page cross-fade instead of cutting.
 * Browsers without the API, and people who asked for less motion, just get the change.
 */
export function vt(change: () => void) {
  const d = document as VTDoc;
  if (!d.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { change(); return; }
  d.startViewTransition(() => flushSync(change));
}

export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query); const f = () => setOn(m.matches);
    m.addEventListener('change', f); f();
    return () => m.removeEventListener('change', f);
  }, [query]);
  return on;
}

/** True while the page is being scrolled down (and past the top), false once it scrolls up. */
export function useScrollAway(active: boolean, set: (away: boolean) => void) {
  useEffect(() => {
    if (!active) { set(false); return; }
    let last = scrollY;
    const f = () => {
      const y = scrollY; const dy = y - last;
      if (Math.abs(dy) < 8) return;
      set(dy > 0 && y > 120); last = y;
    };
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, [active, set]);
}
