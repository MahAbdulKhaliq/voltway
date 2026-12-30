import { afterEach, describe, expect, it, vi } from 'vitest';
import { leadsTo, replaceUrl, samePath } from '../src/lib/soft-nav.ts';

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

describe('leadsTo (B158)', () => {
  const leads = (link: string, at: string) => leadsTo(new URL(link, 'https://voltway.test'), new URL(at, 'https://voltway.test'));
  it('knows the page it is on, whatever that page added to its address', () => {
    expect(leads('/about', '/about/')).toBe(true);
    expect(leads('/compare', '/compare?cars=a,b')).toBe(true);
    expect(leads('/about', '/about#data')).toBe(true);
  });
  it('lets through another page, another car and a part of the page', () => {
    expect(leads('/cars', '/about')).toBe(false);
    expect(leads('/charging?car=b', '/charging?car=a')).toBe(false);
    expect(leads('/about#data', '/about')).toBe(false);
    expect(leads('https://other.test/about', '/about')).toBe(false);
  });
});
