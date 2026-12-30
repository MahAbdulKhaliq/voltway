// Pages pan sideways when the visitor moves between them (B154; the Warframe site's motion): the old
// one slides out as it fades, the new one slides in from the other side, following the order of the
// pages in the header. The header itself stays still. Off with Animations off (B65).
// Plain element animations, not a view transition: those crashed WebKit here (soft-nav-client.ts).
import { samePath } from '../lib/soft-nav.ts';
import { motionOn } from './motion-client.ts';

type PreparationEvent = Event & { from: URL; to: URL; navigationType: string; signal: AbortSignal; loader: () => Promise<void> };

/** 1 = the new page is further right in the header, -1 = further left, 0 = not both listed (fade only). */
export function panDirection(from: string, to: string, order: readonly string[]): -1 | 0 | 1 {
  const [a, b] = [from, to].map((path) => order.findIndex((p) => samePath(p, path)));
  if (a < 0 || b < 0) return 0;
  return Math.sign(b - a) as -1 | 0 | 1;
}

const content = () => [...document.querySelectorAll<HTMLElement>('main, .site-footer')];
const headerOrder = () => [...document.querySelectorAll<HTMLAnchorElement>('.pill-nav a')].map((a) => new URL(a.href).pathname);

/** Keeps the page from scrolling sideways while its content is off to one side (global.css). */
async function whilePanning(animations: Animation[]): Promise<void> {
  const root = document.documentElement;
  root.dataset.panning = '';
  await Promise.allSettled(animations.map((a) => a.finished));
  delete root.dataset.panning;
}

export function initPagePan(): void {
  /** How the next page comes in; null = it just appears. */
  let arriving: -1 | 0 | 1 | null = null;
  // A phone's own swipe back already moved the page.
  let swiped = false;
  addEventListener('popstate', (e) => { swiped = Boolean((e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition); }, true);

  document.addEventListener('astro:before-preparation', (event) => {
    const e = event as PreparationEvent;
    arriving = null;
    if (e.navigationType !== 'traverse') swiped = false;
    const load = e.loader;
    // The old page leaves only once the new one is here, so there is never an empty screen to wait at.
    e.loader = async () => {
      await load();
      if (e.defaultPrevented || e.signal.aborted || swiped || !motionOn() || samePath(e.from.pathname, e.to.pathname)) return;
      const direction = panDirection(e.from.pathname, e.to.pathname, headerOrder());
      const distance = direction * Math.min(innerWidth * 0.06, 60);
      const leaving = content().map((el) => el.animate(
        [{ opacity: 1, translate: '0' }, { opacity: 0, translate: `${-distance}px` }],
        { duration: 90, easing: 'ease-in', fill: 'forwards' },
      ));
      // Another link was clicked meanwhile: this page is still the one showing.
      e.signal.addEventListener('abort', () => leaving.forEach((a) => a.cancel()));
      await whilePanning(leaving);
      if (!e.signal.aborted) arriving = direction;
    };
  });

  document.addEventListener('astro:after-swap', () => {
    if (arriving === null) return;
    const distance = arriving * Math.min(innerWidth * 0.1, 96);
    arriving = null;
    void whilePanning(content().map((el) => el.animate(
      [{ opacity: 0, translate: `${distance}px` }, { opacity: 1, translate: '0' }],
      { duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    )));
  });
}
