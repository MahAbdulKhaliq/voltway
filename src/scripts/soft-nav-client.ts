// The single-page shell's glue (B152), run once per document from Base.astro. The router swaps
// <html> attributes and <body>; this carries over what must survive, parks the live map while
// another page shows, and keeps the persisted header's current-page marks right.
import { samePath } from '../lib/soft-nav.ts';
import { endTransition } from '../lib/view-transition.ts';

const MAP_SELECTOR = '[data-astro-transition-persist="charger-map"]';

type SwapEvent = Event & { newDocument: Document; navigationType: string };

/** The map island is kept alive by moving it into a hidden holder in the next page (see #map-park in global.css). */
function parkMap(next: Document): void {
  if (!document.querySelector(MAP_SELECTOR)) return;
  if (next.querySelector(MAP_SELECTOR)) {
    // Back on the map page: its data is already loaded, so the page's preloads would only refetch it.
    next.head.querySelectorAll('link[rel=preload][as=fetch]').forEach((l) => l.remove());
    return;
  }
  // Never in static markup: a placeholder on a first load of /cars would replace the real island later.
  const park = next.createElement('div');
  park.id = 'map-park';
  park.inert = true;
  const slot = next.createElement('div');
  slot.setAttribute('data-astro-transition-persist', 'charger-map');
  park.append(slot);
  next.body.append(park);
}

function markCurrentPage(): void {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.pill-nav a, #page-list a')) {
    if (samePath(new URL(a.href).pathname, location.pathname)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

/**
 * Back and Forward: islands draw their lists after the swap, so the page can still be too short for
 * the saved position when the router scrolls. Scroll once it is tall enough, unless the visitor moves first.
 */
function finishScroll(top: number): void {
  if (scrollY >= top - 1) return;
  const moved = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const grown = new ResizeObserver(() => {
    if (document.documentElement.scrollHeight - innerHeight < top) return;
    stop();
    scrollTo({ top, behavior: 'instant' });
  });
  const timer = setTimeout(() => stop(), 2000);
  const stop = () => {
    grown.disconnect();
    clearTimeout(timer);
    for (const ev of moved) removeEventListener(ev, stop);
    document.removeEventListener('astro:before-swap', stop);
  };
  for (const ev of moved) addEventListener(ev, stop, { passive: true });
  document.addEventListener('astro:before-swap', stop);
  grown.observe(document.body);
}

/**
 * The router wraps every page swap in a view transition. Ours would show nothing (global.css keeps the
 * root out of them) and it crashed the tab in WebKit, so the router gets a stand-in that only swaps.
 * The theme reveal and the panel morphs use the browser's own (view-transition.ts).
 */
function swapWithoutTransition(): void {
  if (!document.startViewTransition) return;
  document.startViewTransition = ((update: () => Promise<void>) => {
    const done = Promise.resolve().then(update);
    return { updateCallbackDone: done, ready: done, finished: done, skipTransition() {}, types: new Set() };
  }) as unknown as typeof document.startViewTransition;
}

export function initSoftNav(): void {
  let traversing = false;
  swapWithoutTransition();
  document.addEventListener('astro:before-preparation', (event) => {
    const e = event as Event & { loader: () => Promise<void> };
    const load = e.loader;
    e.loader = async () => {
      await load();
      await endTransition();
    };
  });
  document.addEventListener('astro:before-swap', (e) => {
    const next = (e as SwapEvent).newDocument;
    traversing = (e as SwapEvent).navigationType === 'traverse';
    // The router replaces <html>'s attributes; the new page's own inline script never ran.
    for (const key of ['theme', 'motion'] as const) {
      const live = document.documentElement.dataset[key];
      if (live === undefined) delete next.documentElement.dataset[key];
      else next.documentElement.dataset[key] = live;
    }
    document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close());
    parkMap(next);
  });
  document.addEventListener('astro:after-swap', () => {
    markCurrentPage();
    if (traversing) finishScroll((history.state as { scrollY?: number } | null)?.scrollY ?? 0);
  });
}
