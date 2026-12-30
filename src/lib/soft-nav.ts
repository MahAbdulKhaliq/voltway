// Helpers for the single-page shell (B152): pages swap without reloading the document, so code
// that used to run once per page load has to cope with the address and the map's visibility changing.
import { useSyncExternalStore } from 'react';

const bare = (path: string) => path.replace(/\/$/, '') || '/';

/** Two paths are the same page; a trailing slash doesn't matter (links on the site have none). */
export const samePath = (a: string, b: string) => bare(a) === bare(b);

/** Whether a link leads to the page at an address (B158). A plain page link matches whatever that page has added after "?". */
export const leadsTo = (link: URL, at: URL): boolean =>
  link.href === at.href || (link.origin === at.origin && samePath(link.pathname, at.pathname) && !link.hash && (!link.search || link.search === at.search));

/**
 * Rewrites the address bar without adding a history entry. Keeps history.state (the router ignores
 * Back to an entry whose state is null) and does nothing once the visitor has left the page: a page
 * on its way out must not write its address over the next entry.
 */
export function replaceUrl(url: string): void {
  if (!samePath(new URL(url, location.href).pathname, location.pathname)) return;
  history.replaceState(history.state, '', url);
}

const subscribe = (onChange: () => void) => {
  document.addEventListener('astro:after-swap', onChange);
  return () => document.removeEventListener('astro:after-swap', onChange);
};

/** False while the map is parked off screen (soft-nav-client.ts) because another page is showing. */
export function useMapShown(): boolean {
  return useSyncExternalStore(subscribe, () => !document.getElementById('map-park'), () => true);
}
