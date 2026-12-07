// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { completeGames, gameOffer, type PricedGame, type Prices } from './pricing.ts';

// The Copa SESI 3x3: R$ 4,99 a clip, R$ 19,90 a whole game of 13 clips.
const clips = (game: string, n: number) => Array.from({ length: n }, (_, i) => `${game}-${i + 1}`);
const a: PricedGame = { id: 'a', clips: clips('a', 13) };
const b: PricedGame = { id: 'b', clips: clips('b', 13) };
const prices: Prices = { clipCents: 499, gameCents: 1990, tiers: [] };

test('3 clips of a game stay clip by clip', () => {
  const r = completeGames(clips('a', 3), [a, b], prices);
  assert.equal(r.picked.size, 3);
  assert.deepEqual(r.completed, []);
});

test('the 4th clip of a game completes it: R$ 19,96 would be more than R$ 19,90', () => {
  const r = completeGames(clips('a', 4), [a, b], prices);
  assert.equal(r.picked.size, 13);
  assert.deepEqual(r.completed, ['a']);
});

test('5 clips of a game complete it', () => {
  const r = completeGames(clips('a', 5), [a, b], prices);
  assert.deepEqual(r.completed, ['a']);
});

test('a game the buyer keeps clip by clip is never completed', () => {
  const r = completeGames(clips('a', 5), [a, b], prices, new Set(['a']));
  assert.equal(r.picked.size, 5);
  assert.deepEqual(r.completed, []);
});

test('two games: only the one past the price is completed', () => {
  const r = completeGames([...clips('a', 4), ...clips('b', 2)], [a, b], prices);
  assert.deepEqual(r.completed, ['a']);
  assert.equal(r.picked.size, 15);
});

test('no game price: nothing is completed', () => {
  const r = completeGames(clips('a', 6), [a], { clipCents: 499, gameCents: null, tiers: [] });
  assert.deepEqual(r.completed, []);
});

test('with a tier, the discounted clips are compared, not the list price', () => {
  // 30% off from 4 clips: 4 × 4,99 × 0,7 = 13,97, still under the game; 6 clips are 20,96, over it.
  const tiered: Prices = { clipCents: 499, gameCents: 1990, tiers: [{ min: 4, pct: 30 }] };
  assert.deepEqual(completeGames(clips('a', 4), [a], tiered).completed, []);
  assert.deepEqual(completeGames(clips('a', 6), [a], tiered).completed, ['a']);
});

test('offer: 3 clips are R$ 4,93 away from the whole game', () => {
  assert.deepEqual(gameOffer(clips('a', 3), [a, b], prices), { game: 'a', extraCents: 493, clips: 13 });
});

test('offer: 2 clips are too far (R$ 9,92 more)', () => {
  assert.equal(gameOffer(clips('a', 2), [a, b], prices), null);
});

test('offer: none for a complete game or a kept one', () => {
  assert.equal(gameOffer(clips('a', 13), [a], prices), null);
  assert.equal(gameOffer(clips('a', 3), [a], prices, new Set(['a'])), null);
});
