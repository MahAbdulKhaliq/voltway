// The browser's view transitions, for the theme reveal and the panel morphs. Everything goes through
// here because WebKit crashes when one overlaps a page change (B152): when the page content is animated
// (the pan, B154) or swapped before a transition is over and drawn.

export interface ViewTransition { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void }
type Start = (update: () => void) => ViewTransition;

let running: { vt: ViewTransition; over: Promise<void> } | null = null;

/** Two drawn frames; a hidden tab draws none, so not longer than a moment. */
const drawn = () => new Promise<void>((resolve) => {
  setTimeout(resolve, 100);
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
});

/** Starts a transition; null, without running `update`, where the browser has none or a page is panning. */
export function startTransition(update: () => void): ViewTransition | null {
  // The document's own copy is the router's stand-in (soft-nav-client.ts); the browser's is on the prototype.
  const start = (Document.prototype as unknown as { startViewTransition?: Start }).startViewTransition;
  if (!start || 'panning' in document.documentElement.dataset) return null;
  const vt = start.call(document, update);
  vt.ready.catch(() => {}); // rejects when it is cut short
  const mine = { vt, over: vt.finished.catch(() => {}).then(drawn) };
  running = mine;
  void mine.over.then(() => { if (running === mine) running = null; });
  return vt;
}

/** Cuts a running transition short. Its change is on the page, and drawn, by the time this resolves. */
export async function endTransition(): Promise<void> {
  if (!running) return;
  running.vt.skipTransition();
  await running.over;
}
