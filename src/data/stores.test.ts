import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playStoreUrlFor } from './stores.ts';

const CODE = 'AbCdEfGhIjKlMnOpQrStUv';

test('playStoreUrlFor keeps the store URL and adds the encoded share referrer', () => {
  const url = playStoreUrlFor(CODE, 'https://play.google.com/store/apps/details?id=app.reprize.mobile');
  assert.equal(url, `https://play.google.com/store/apps/details?id=app.reprize.mobile&referrer=share%3D${CODE}`);
});

test('playStoreUrlFor encodes unsafe characters of the code', () => {
  assert.ok(playStoreUrlFor('a&b=c', 'https://play.google.com/store/apps/details?id=x').endsWith('&referrer=share%3Da%26b%3Dc'));
});

test('playStoreUrlFor starts the query when the store URL has none', () => {
  assert.equal(playStoreUrlFor(CODE, 'https://example.com/app'), `https://example.com/app?referrer=share%3D${CODE}`);
});
