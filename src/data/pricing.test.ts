// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import cases from './pricing-cases.json' with { type: 'json' };
import { quote } from './pricing.ts';

for (const c of cases) {
  test(`pricing parity: ${c.name}`, () => {
    const q = quote(c.picked, c.games, c.prices);
    assert.equal(q.totalCents, c.totalCents);
    assert.deepEqual([...q.wholeGames].sort(), [...c.wholeGames].sort());
  });
}
