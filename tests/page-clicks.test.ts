import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Just enough of a document for the scripts' own logic: events, and one link under the pointer.
let doc: EventTarget & { link?: { href: string; hasAttribute: () => boolean; target: string }; closest?: () => unknown };
const site = 'https://voltway.test';

beforeEach(async () => {
  vi.resetModules();
  doc = new EventTarget();
  doc.closest = () => doc.link;
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', { href: `${site}/about` });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal('scrollTo', vi.fn());
  (await import('../src/scripts/repeat-clicks-client.ts')).initRepeatClicks();
});
afterEach(() => vi.unstubAllGlobals());

/** True when the click was left to the router, which would load the page. */
function click(path: string): boolean {
  doc.link = { href: site + path, hasAttribute: () => false, target: '' };
  return doc.dispatchEvent(new Event('click', { cancelable: true }));
}

/** The router starts loading a page; `arrive` or `fail` ends its request. */
function startLoading(path: string, from = '/about') {
  let end = () => {};
  const request = new Promise<void>((resolve) => { end = resolve; });
  const e = Object.assign(new Event('astro:before-preparation', { cancelable: true }), {
    from: new URL(site + from), to: new URL(site + path), signal: new AbortController().signal, loader: () => request,
  });
  doc.dispatchEvent(e);
  let settled = false;
  void e.loader().then(() => { settled = true; });
  const tick = () => new Promise((resolve) => setTimeout(resolve));
  return {
    arrive: async () => { end(); await tick(); return settled; },
    fail: async () => { e.preventDefault(); end(); await tick(); },
  };
}

describe('repeat clicks (B158)', () => {
  it('ignores the current page and lets another one through', () => {
    expect(click('/about')).toBe(false);
    expect(click('/cars')).toBe(true);
  });

  it('ignores a page that is already loading, but not a different one', () => {
    startLoading('/cars');
    expect(click('/cars')).toBe(false);
    expect(click('/compare')).toBe(true);
  });

  it('keeps the visitor here when they click the current page while another loads', async () => {
    const cars = startLoading('/cars');
    expect(click('/about')).toBe(false);
    expect(await cars.arrive()).toBe(false); // never handed to the router
    expect(click('/cars')).toBe(true);
  });

  it('does not reload the current page once the next one is sliding in', async () => {
    const cars = startLoading('/cars');
    expect(await cars.arrive()).toBe(true);
    expect(click('/about')).toBe(false);
  });

  it('lets the link work again after its page failed to load', async () => {
    await startLoading('/cars').fail();
    expect(click('/cars')).toBe(true);
  });
});

describe('endTransition (B152): WebKit crashes if the page swaps during a transition', () => {
  it('cuts a running transition short and waits for it', async () => {
    const order: string[] = [];
    let finish = () => {};
    const finished = new Promise<void>((resolve) => { finish = () => { order.push('finished'); resolve(); }; });
    class FakeDocument {}
    Object.assign(FakeDocument.prototype, {
      startViewTransition: () => ({ ready: Promise.resolve(), finished, skipTransition: () => { order.push('skipped'); setTimeout(finish); } }),
    });
    vi.stubGlobal('Document', FakeDocument);
    vi.stubGlobal('requestAnimationFrame', (draw: () => void) => setTimeout(() => { order.push('frame'); draw(); }));
    Object.assign(doc, { documentElement: { dataset: {} } });
    const { startTransition, endTransition } = await import('../src/lib/view-transition.ts');
    expect(startTransition(() => {})).not.toBeNull();
    await endTransition();
    order.push('swap');
    await endTransition(); // nothing left to end
    Object.assign(doc, { documentElement: { dataset: { panning: '' } } });
    expect(startTransition(() => {})).toBeNull(); // none during a pan either
    expect(order).toEqual(['skipped', 'finished', 'frame', 'frame', 'swap']);
  });
});
