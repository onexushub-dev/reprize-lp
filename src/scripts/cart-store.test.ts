// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CART_DAYS, emptyCart, parseCart, serializeCart } from './cart-store.ts';
import { reviewOf } from './cart-review.ts';
import type { PricedGame, Prices } from '../data/pricing.ts';

const all = () => true;
const now = Date.UTC(2026, 11, 6);

test('a cart comes back as it was saved', () => {
  const cart = { picked: new Set(['c1', 'c2']), chosen: new Set(['c1']), auto: new Set(['g1']), keep: new Set(['g2']) };
  const back = parseCart(serializeCart(cart, now), now, all, all);
  assert.deepEqual([...back.picked], ['c1', 'c2']);
  assert.deepEqual([...back.chosen], ['c1']);
  assert.deepEqual([...back.auto], ['g1']);
  assert.deepEqual([...back.keep], ['g2']);
});

test('a cart older than 30 days is forgotten', () => {
  const cart = { ...emptyCart(), picked: new Set(['c1']) };
  const old = serializeCart(cart, now - (CART_DAYS + 1) * 864e5);
  assert.equal(parseCart(old, now, all, all).picked.size, 0);
});

test('clips the team took down are dropped', () => {
  const cart = { ...emptyCart(), picked: new Set(['c1', 'gone']), chosen: new Set(['c1', 'gone']) };
  const back = parseCart(serializeCart(cart, now), now, (id) => id !== 'gone', all);
  assert.deepEqual([...back.picked], ['c1']);
  assert.deepEqual([...back.chosen], ['c1']);
});

test('the old visit-only cart (a list of ids) is read as clips picked one by one', () => {
  const back = parseCart('["c1","c2"]', now, all, all);
  assert.deepEqual([...back.picked], ['c1', 'c2']);
  assert.deepEqual([...back.chosen], ['c1', 'c2']);
});

test('garbage gives an empty cart', () => {
  assert.equal(parseCart('{nope', now, all, all).picked.size, 0);
  assert.equal(parseCart('42', now, all, all).picked.size, 0);
  assert.equal(parseCart(null, now, all, all).picked.size, 0);
});

const game: PricedGame = { id: 'g', clips: ['g1', 'g2', 'g3', 'g4'] };
const other: PricedGame = { id: 'h', clips: ['h1', 'h2'] };
const prices: Prices = { clipCents: 499, gameCents: 1990, tiers: [] };

test('review: a whole game is one line, loose clips one line each, in the page order', () => {
  const r = reviewOf(['h2', 'g1', 'g2', 'g3', 'g4'], [game, other], prices, new Set(['g']));
  assert.deepEqual(r.lines, [
    { kind: 'game', game: 'g', clips: 4, cents: 1990, auto: true },
    { kind: 'clip', game: 'h', clip: 'h2' },
  ]);
  assert.equal(r.totalCents, 1990 + 499);
  assert.equal(r.fullCents, 5 * 499);
  assert.equal(r.savingCents, 5 * 499 - 2489);
});

test('review: the total the server agreed to wins', () => {
  assert.equal(reviewOf(['h1'], [game, other], prices, new Set(), 450).totalCents, 450);
});
