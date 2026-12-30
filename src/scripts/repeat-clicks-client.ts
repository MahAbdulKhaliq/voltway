// Links to a page that is already showing, or already on its way, don't load it again (B158).
import { leadsTo } from '../lib/soft-nav.ts';
import { motionOn } from './motion-client.ts';

type PreparationEvent = Event & { from: URL; to: URL; signal: AbortSignal; loader: () => Promise<void> };

/** Sent when a click keeps the visitor on this page: the side menu closes, the loader goes. */
export const STAY_EVENT = 'voltway:stay';

export function initRepeatClicks(): void {
  let pending: { from: URL; to: URL; loaded: boolean; dropped: boolean } | null = null;

  document.addEventListener('astro:before-preparation', (event) => {
    const e = event as PreparationEvent;
    const mine = { from: e.from, to: e.to, loaded: false, dropped: false };
    pending = mine;
    e.signal.addEventListener('abort', () => { if (pending === mine) pending = null; });
    const load = e.loader;
    e.loader = async () => {
      await load();
      // It couldn't be loaded and is opened the ordinary way. If that fails too, its links still work here.
      if (e.defaultPrevented && pending === mine) pending = null;
      // The router can't be told to give up a page. One that never finishes loading does the same: it
      // changes nothing, and the next click ends it.
      if (mine.dropped) await new Promise(() => {});
      mine.loaded = true;
    };
  });
  document.addEventListener('astro:after-swap', () => { pending = null; });

  // Capture: before the router's own click listener, which leaves a prevented click alone.
  document.addEventListener('click', (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const link = (e.target as Element | null)?.closest?.('a');
    if (!link?.href || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const to = new URL(link.href);
    if (pending) {
      if (leadsTo(to, pending.to)) return e.preventDefault();
      // Too late to stay: the other page is already coming in.
      if (pending.loaded && leadsTo(to, pending.from)) return e.preventDefault();
    }
    // A link to a part of this page (/about#data) still scrolls there.
    if (to.hash || !leadsTo(to, new URL(location.href))) return;
    e.preventDefault();
    if (pending) pending.dropped = true;
    pending = null;
    document.dispatchEvent(new Event(STAY_EVENT));
    scrollTo({ top: 0, behavior: motionOn() ? 'smooth' : 'instant' });
  }, true);
}
