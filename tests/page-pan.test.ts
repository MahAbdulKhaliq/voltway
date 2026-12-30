import { describe, expect, it } from 'vitest';
import { panDirection } from '../src/scripts/page-pan-client.ts';

const order = ['/', '/charging', '/cars', '/compare', '/about'];

describe('panDirection (B154)', () => {
  it('follows the order of the pages in the header', () => {
    expect(panDirection('/', '/cars', order)).toBe(1);
    expect(panDirection('/about', '/compare', order)).toBe(-1);
  });
  it('ignores a trailing slash', () => expect(panDirection('/cars/', '/', order)).toBe(-1));
  it('has no direction for a page that is not in the header', () => {
    expect(panDirection('/404', '/cars', order)).toBe(0);
    expect(panDirection('/cars', '/404', order)).toBe(0);
  });
});
