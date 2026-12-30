// The yellow mark behind the current page's name in the header slides to the next page's name (B155).
// It is each link's ::before (Base.astro), so it is right without this script; this only animates it.
import { motionOn } from './motion-client.ts';

const SLIDE = { duration: 210, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
const current = () => document.querySelector<HTMLElement>('.pill-nav a[aria-current="page"]');

export function initNavMark(): void {
  let from: { link: HTMLElement; left: number; right: number; ink: string } | null = null;

  // Before the swap: moving the header into the new page can end a slide that is still running.
  document.addEventListener('astro:before-swap', () => {
    const link = current();
    from = null;
    if (!link?.offsetWidth || !motionOn()) return;
    const mark = getComputedStyle(link, '::before');
    from = {
      link,
      left: link.offsetLeft + parseFloat(mark.left),
      right: link.offsetLeft + link.offsetWidth - parseFloat(mark.right),
      ink: getComputedStyle(link).color,
    };
  });

  // Runs after soft-nav-client.ts has moved aria-current.
  document.addEventListener('astro:after-swap', () => {
    const link = current();
    if (!from || !link || link === from.link) return;
    // Its edges move, not its scale, so the ends stay round.
    link.animate(
      [
        { left: `${from.left - link.offsetLeft}px`, right: `${link.offsetLeft + link.offsetWidth - from.right}px` },
        { left: '0px', right: '0px' },
      ],
      { ...SLIDE, pseudoElement: '::before' },
    );
    // The names change colour with it, or the new one is dark on dark until the mark arrives.
    const plain = getComputedStyle(from.link).color;
    link.animate([{ color: plain }, { color: from.ink }], SLIDE);
    from.link.animate([{ color: from.ink }, { color: plain }], SLIDE);
  });
}
