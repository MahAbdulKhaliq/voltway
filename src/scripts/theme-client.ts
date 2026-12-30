// Light/dark theme (owner decision B20). The device setting decides until the visitor picks;
// the pick is stored and applied as data-theme on <html> (an inline script in Base.astro
// applies it before first paint). Islands redraw canvas colours on "voltway:theme".

import { getItem, setItem, KEYS } from '../lib/storage.ts';
import { motionOn } from './motion-client.ts';

export type Theme = 'light' | 'dark';

export function currentTheme(): Theme {
  const picked = document.documentElement.dataset.theme;
  if (picked === 'light' || picked === 'dark') return picked;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function savedTheme(): Theme | null {
  const v = getItem(KEYS.theme);
  return v === 'light' || v === 'dark' ? v : null;
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  setItem(KEYS.theme, theme);
  window.dispatchEvent(new CustomEvent('voltway:theme', { detail: theme }));
}

/** The visitor's pick in Settings (B65): a fixed theme, or follow the device ('system'). */
export type ThemeChoice = Theme | 'system';
export const themeChoice = (): ThemeChoice => savedTheme() ?? 'system';

export function chooseTheme(choice: ThemeChoice): void {
  if (choice !== 'system') return setTheme(choice);
  delete document.documentElement.dataset.theme;
  setItem(KEYS.theme, 'system');
  window.dispatchEvent(new CustomEvent('voltway:theme', { detail: currentTheme() }));
}

// B153: a change of the theme on screen is revealed as a circle growing from the gear (a view
// transition; the method of the bitcoin site's settings panel). The reveal is on <html> only for
// its own duration, because global.css keeps the root out of view transitions for the panel morphs.
let latestReveal = 0;
/** The longest a reveal waits for the map; a slow connection gets the reveal with the map still loading. */
const PREPARE_MS = 1200;
type Prepare = (next: Theme) => Promise<void>;
const preparers = new Set<Prepare>();
/** Registers work that has to finish before a reveal starts (the map's new colours). Returns its removal. */
export function beforeReveal(prepare: Prepare): () => void {
  preparers.add(prepare);
  return () => { preparers.delete(prepare); };
}

type Transitions = { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };

export async function revealTheme(choice: ThemeChoice, origin: Element): Promise<void> {
  const mine = ++latestReveal;
  const doc = document as Document & Transitions;
  const before = currentTheme();
  const after = choice === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
  const apply = () => chooseTheme(choice);
  // Animations is the site's own setting (motionOn), not the device's reduce-motion signal (B65).
  if (after === before || !motionOn() || !doc.startViewTransition) return apply();
  await Promise.race([
    Promise.all([...preparers].map((prepare) => prepare(after))),
    new Promise((resolve) => setTimeout(resolve, PREPARE_MS)),
  ]);
  if (mine !== latestReveal) return; // another choice was made meanwhile
  const r = origin.getBoundingClientRect();
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.dataset.themeReveal = '';
  // A quick second click skips this one; only the newest reveal may clear the attribute.
  const done = () => { if (mine === latestReveal) delete root.dataset.themeReveal; };
  // The browser runs this a frame later: a newer choice may have been applied already.
  const vt = doc.startViewTransition(() => { if (mine === latestReveal) apply(); });
  vt.finished.then(done, done);
  vt.ready.then(
    () => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'cubic-bezier(.16, 1, .3, 1)', pseudoElement: '::view-transition-new(root)' },
    ),
    done,
  );
}
