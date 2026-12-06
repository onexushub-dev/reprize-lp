// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isShopPath } from './shop-path.ts';

test('shop pages: the events, an order and my clips, in any locale', () => {
  for (const [path, want] of [
    ['/eventos', true],
    ['/eventos/', true],
    ['/eventos/copa-sesi-3x3', true],
    ['/orders/ABC', true],
    ['/my-clips', true],
    ['/en/my-clips', true],
    ['/', false],
    ['/download', false],
    ['/eventosx', false],
    ['/privacy', false],
  ] as const) {
    assert.equal(isShopPath(path), want, path);
  }
});
