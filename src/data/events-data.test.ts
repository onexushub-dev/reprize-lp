// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { withCovers } from './events.ts';

const toUrl = (key: string | null | undefined) => (key ? `https://media/${key}` : null);

test('a paid answer gets each cover key turned into a URL', () => {
  const body = {
    state: 'paid',
    email: 'a@b.co',
    items: [{ label: 'Jogo 1', files: [{ label: 'Clipe 1', cover: 'c/1.jpg' }, { label: 'Clipe 2', cover: null }, { label: 'Clipe 3' }] }],
  };
  const out = withCovers(body, toUrl) as typeof body;
  assert.deepEqual(
    out.items[0].files.map((f) => f.cover),
    ['https://media/c/1.jpg', null, null],
  );
  assert.equal(body.items[0].files[0].cover, 'c/1.jpg', 'the input is not changed');
});

test('anything else passes through untouched', () => {
  const pending = { state: 'pending' };
  assert.equal(withCovers(pending, toUrl), pending);
  assert.equal(withCovers(null, toUrl), null);
  const odd = { state: 'paid', items: 'nope' };
  assert.equal(withCovers(odd, toUrl), odd);
});
