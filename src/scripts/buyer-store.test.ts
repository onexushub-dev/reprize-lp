// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BUYER_KEY,
  applyAnswer,
  groupByEvent,
  loadBuyer,
  maskEmail,
  migrateLegacy,
  orderForEvent,
  parseBuyer,
  removeOrder,
  saveBuyer,
  serverAnswer,
  signOut,
  stateLabel,
  type Buyer,
  type BuyerOrder,
} from './buyer-store.ts';
import type { OrderAnswer } from './order-view.ts';

const EMPTY: Buyer = { email: null, orders: [] };
const codeOf = (n: number) => String(n).padStart(22, '0');
const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, n));

const file = { label: 'f', original: 'o', focus: 'f', removed: false, cover: null };
function paid(email: string, files: number[] = [1], event = { name: 'Copa X', slug: 'copa-x' }): OrderAnswer {
  return {
    state: 'paid',
    email,
    event,
    downloadUntil: '2026-12-20T12:00:00Z',
    items: files.map((n, i) => ({ label: `item ${i}`, files: Array.from({ length: n }, () => file) })),
  };
}
function order(over: Partial<BuyerOrder>): BuyerOrder {
  return {
    code: codeOf(1), eventId: null, eventSlug: 's', eventName: 'n', state: 'paid',
    downloadUntil: null, clipCount: null, submitted: false, savedAt: at(0).toISOString(), ...over,
  };
}

test('parseBuyer reads garbage as an empty buyer', () => {
  for (const raw of [null, 'x', '[]', '{"email":3,"orders":"no"}']) assert.deepEqual(parseBuyer(raw), EMPTY);
  const good = order({ code: codeOf(1) });
  const raw = JSON.stringify({ email: 'a@b.c', orders: [good, { ...good, code: 'bad' }] });
  assert.deepEqual(parseBuyer(raw), { email: 'a@b.c', orders: [good] });
});

test('a paid answer stores the e-mail, the event and the clip count', () => {
  const buyer = applyAnswer(EMPTY, codeOf(1), paid('ana@example.com', [1, 2]), {}, at(1));
  assert.equal(buyer.email, 'ana@example.com');
  assert.equal(buyer.orders.length, 1);
  assert.equal(buyer.orders[0].state, 'paid');
  assert.equal(buyer.orders[0].clipCount, 3);
  assert.equal(buyer.orders[0].eventName, 'Copa X');
});

test('saving the same order again keeps one entry and its first savedAt', () => {
  const first = applyAnswer(EMPTY, codeOf(1), { state: 'pending' }, { eventId: 'ev1', eventSlug: 'copa-x', eventName: '' }, at(1));
  const second = applyAnswer(first, codeOf(1), paid('ana@example.com'), {}, at(2));
  assert.equal(second.orders.length, 1);
  assert.equal(second.orders[0].savedAt, at(1).toISOString());
  assert.equal(second.orders[0].state, 'paid');
  assert.equal(second.orders[0].eventId, 'ev1');
});

test('a pending answer without an event id adds nothing', () => {
  assert.deepEqual(applyAnswer(EMPTY, codeOf(1), { state: 'pending' }, {}, at(1)), EMPTY);
});

test('expired and not_found forget the order', () => {
  const buyer = applyAnswer(EMPTY, codeOf(1), paid('ana@example.com'), {}, at(1));
  for (const state of ['expired', 'not_found'] as const) {
    assert.equal(applyAnswer(buyer, codeOf(1), { state }, {}, at(2)).orders.length, 0);
  }
  assert.equal(removeOrder(buyer, codeOf(1)).orders.length, 0);
});

test('the newest e-mail wins and older orders stay', () => {
  const a = applyAnswer(EMPTY, codeOf(1), paid('ana@example.com'), {}, at(1));
  const b = applyAnswer(a, codeOf(2), paid('bia@example.com'), {}, at(2));
  assert.equal(b.email, 'bia@example.com');
  assert.equal(b.orders.length, 2);
});

test('keeps at most 50 orders, newest first', () => {
  let buyer = EMPTY;
  for (let i = 1; i <= 51; i++) buyer = applyAnswer(buyer, codeOf(i), paid('ana@example.com'), {}, at(i));
  assert.equal(buyer.orders.length, 50);
  assert.equal(buyer.orders[0].code, codeOf(51));
});

test('migrates legacy keys once', () => {
  const code = 'abcdefghijklmnopqrstuv';
  const entries: [string, string][] = [
    ['reprize-order-ev1', JSON.stringify({ code, submitted: true })],
    ['reprize-order-ev2', 'garbage'],
  ];
  const once = migrateLegacy(EMPTY, entries, at(1));
  assert.equal(once.orders.length, 1);
  assert.equal(once.orders[0].eventId, 'ev1');
  assert.equal(once.orders[0].state, 'pending');
  assert.equal(once.orders[0].submitted, true);
  assert.equal(migrateLegacy(once, entries, at(2)).orders.length, 1);
});

test('orderForEvent finds the newest pending or paid order of the event', () => {
  const buyer: Buyer = {
    email: null,
    orders: [
      order({ code: codeOf(3), eventId: 'ev1', state: 'refunded', savedAt: at(3).toISOString() }),
      order({ code: codeOf(2), eventId: 'ev1', state: 'paid', savedAt: at(2).toISOString() }),
      order({ code: codeOf(1), eventId: 'ev1', state: 'pending', savedAt: at(1).toISOString() }),
    ],
  };
  assert.equal(orderForEvent(buyer, 'ev1')?.code, codeOf(2));
  assert.equal(orderForEvent(buyer, 'ev2'), null);
});

test('groupByEvent groups by slug in order of appearance', () => {
  const groups = groupByEvent([order({ code: codeOf(1), eventSlug: 'a' }), order({ code: codeOf(2), eventSlug: 'b' }), order({ code: codeOf(3), eventSlug: 'a' })]);
  assert.deepEqual(groups.map((g) => [g.eventSlug, g.orders.length]), [['a', 2], ['b', 1]]);
});

test('stateLabel', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  assert.equal(stateLabel(order({ state: 'paid', downloadUntil: '2026-12-11T00:00:00Z' }), now), 'Pago');
  assert.equal(stateLabel(order({ state: 'paid', downloadUntil: '2026-12-09T00:00:00Z' }), now), 'Expirado');
  assert.equal(stateLabel(order({ state: 'ended' }), now), 'Expirado');
  assert.equal(stateLabel(order({ state: 'pending' }), now), 'Aguardando pagamento');
  assert.equal(stateLabel(order({ state: 'refunded' }), now), 'Reembolsado');
});

test('maskEmail', () => {
  assert.equal(maskEmail('Marcus@Gmail.com'), 'm•••@gmail.com');
  assert.equal(maskEmail('a@x.com'), 'a•••@x.com');
  assert.equal(maskEmail(' Ana@Example.COM '), 'a•••@example.com');
});

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

test('loadBuyer survives a throwing storage', () => {
  const boom = () => { throw new Error('no storage'); };
  const storage = { getItem: boom, setItem: boom, removeItem: boom, key: boom, clear: boom, get length(): number { return boom(); } } as unknown as Storage;
  assert.deepEqual(loadBuyer(storage), EMPTY);
  assert.doesNotThrow(() => saveBuyer(EMPTY, storage));
  assert.doesNotThrow(() => signOut(storage));
});

test('loadBuyer moves legacy keys into the buyer entry', () => {
  const storage = memory();
  storage.setItem('reprize-order-ev1', JSON.stringify({ code: 'abcdefghijklmnopqrstuv', submitted: false }));
  const buyer = loadBuyer(storage);
  assert.equal(buyer.orders.length, 1);
  assert.equal(storage.getItem('reprize-order-ev1'), null);
  assert.equal(parseBuyer(storage.getItem(BUYER_KEY)).orders.length, 1);
});

test('signOut removes the entry', () => {
  const storage = memory();
  saveBuyer(applyAnswer(EMPTY, codeOf(1), paid('ana@example.com'), {}, at(1)), storage);
  assert.notEqual(storage.getItem(BUYER_KEY), null);
  signOut(storage);
  assert.equal(storage.getItem(BUYER_KEY), null);
});

test('serverAnswer: only an answer the server actually gave is kept', () => {
  const paid = { state: 'ended', email: 'a@b.co', event: { name: 'E', slug: 'e' }, downloadUntil: '2026-12-01T00:00:00Z' };
  assert.deepEqual(serverAnswer(200, paid), paid);
  assert.deepEqual(serverAnswer(200, { state: 'not_found' }), { state: 'not_found' });
  // The function's own "no such order" may still remove it.
  assert.deepEqual(serverAnswer(404, { state: 'not_found' }), { state: 'not_found' });
  // Rate limits, bad requests, auth errors and server errors say nothing about the order.
  for (const status of [400, 401, 403, 429, 500, 502, 503]) assert.equal(serverAnswer(status, { state: 'not_found' }), null, String(status));
  assert.equal(serverAnswer(404, { state: 'paid' }), null);
  assert.equal(serverAnswer(200, { error: 'server' }), null);
  assert.equal(serverAnswer(200, { state: 'weird' }), null);
  assert.equal(serverAnswer(200, null), null);
});
