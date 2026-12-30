import { afterEach, describe, expect, it, vi } from 'vitest';
import { replaceUrl, samePath } from '../src/lib/soft-nav.ts';

function stubPage(href: string, state: unknown) {
  const url = new URL(href);
  const replaceState = vi.fn();
  vi.stubGlobal('location', { href: url.href, pathname: url.pathname });
  vi.stubGlobal('history', { state, replaceState });
  return replaceState;
}

afterEach(() => vi.unstubAllGlobals());

describe('replaceUrl (B152)', () => {
  it('rewrites the address and keeps the history state', () => {
    const state = { index: 3 };
    const replaceState = stubPage('https://voltway.test/compare', state);
    replaceUrl('/compare?cars=a,b');
    expect(replaceState).toHaveBeenCalledWith(state, '', '/compare?cars=a,b');
  });

  it('leaves the address alone once another page is showing', () => {
    const replaceState = stubPage('https://voltway.test/cars', { index: 1 });
    replaceUrl('/charging?car=tesla/model-y');
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('treats a trailing slash as the same page', () => {
    const replaceState = stubPage('https://voltway.test/compare/', null);
    replaceUrl('/compare?cars=a');
    expect(replaceState).toHaveBeenCalledOnce();
  });
});

describe('samePath (the pages marked aria-current)', () => {
  it('matches a path with or without a trailing slash', () => {
    expect(samePath('/cars', '/cars/')).toBe(true);
    expect(samePath('/', '/')).toBe(true);
  });
  it('tells pages apart', () => {
    expect(samePath('/cars', '/compare')).toBe(false);
    expect(samePath('/', '/about')).toBe(false);
    expect(samePath('/cars', '/cars/some-car')).toBe(false);
  });
});
