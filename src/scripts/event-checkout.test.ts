// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  PIX_HINT_AFTER_MS,
  POLL_EVERY_MS,
  RETRY_LIMIT_MS,
  SOON,
  WAIT_LIMIT_MS,
  afterPoll,
  checkoutFailure,
  isOrderAnswer,
  linkOnClose,
  resumeAction,
  readOpened,
  viewParts,
  waitText,
  keepPending,
} from './event-checkout.ts';
import { applyAnswer, isCode, parseStored, type Buyer } from './buyer-store.ts';
import type { OrderAnswer } from './order-view.ts';

test('timing: polls every 2 s, Pix hint after 15 s, gives up after 10 min, retries for 2 min', () => {
  assert.equal(POLL_EVERY_MS, 2_000);
  assert.equal(PIX_HINT_AFTER_MS, 15_000);
  assert.equal(WAIT_LIMIT_MS, 600_000);
  assert.equal(RETRY_LIMIT_MS, 120_000);
});

test('the order code is 22 letters or digits', () => {
  assert.ok(isCode('0123456789abcdefghijKL'));
  assert.ok(!isCode('0123456789abcdefghijK'));
  assert.ok(!isCode('0123456789abcdefghij-L'));
  assert.ok(!isCode(null));
});

test('checkout failures: price changed', () => {
  const f = checkoutFailure(409, { error: 'price_changed', totalCents: 4590 });
  assert.equal(f.totalCents, 4590);
  assert.match(f.text, /^O preço mudou para R\$\s?45,90\. Confira o total e toque de novo\.$/);
});

test('checkout failures: price changed without a total is a plain failure', () => {
  const f = checkoutFailure(409, { error: 'price_changed' });
  assert.equal(f.totalCents, undefined);
  assert.equal(f.text, 'Não deu para abrir o pagamento. Tente de novo.');
});

test('checkout failures: clips unavailable', () => {
  const many = checkoutFailure(409, { error: 'clips_unavailable', clips: ['a', 'b', 7] });
  assert.deepEqual(many.unavailable, ['a', 'b']);
  assert.equal(many.text, '2 clipes saíram da venda e foram tirados do carrinho.');
  const one = checkoutFailure(409, { error: 'clips_unavailable', clips: ['a'] });
  assert.equal(one.text, '1 clipe saiu da venda e foi tirado do carrinho.');
});

test('checkout failures: the fixed messages', () => {
  assert.equal(checkoutFailure(410, { error: 'sales_closed' }).text, 'As vendas deste evento terminaram.');
  assert.equal(checkoutFailure(400, { error: 'currency_unsupported' }).text, 'A compra ainda não está disponível para este evento.');
  assert.equal(checkoutFailure(400, { error: 'empty' }).text, 'Escolha pelo menos um clipe.');
  assert.equal(checkoutFailure(400, { error: 'too_many' }).text, 'Escolha até 200 clipes por compra.');
  assert.equal(checkoutFailure(404, { error: 'not_found' }).text, SOON);
  assert.equal(checkoutFailure(404, null).text, SOON);
  assert.equal(SOON, 'A compra abre em breve. Seus clipes escolhidos ficam guardados nesta página.');
  for (const [status, body] of [
    [500, { error: 'server' }],
    [502, { error: 'server' }],
    [400, { error: 'bad_request' }],
    [200, {}],
    [500, null],
  ] as const) {
    assert.equal(checkoutFailure(status, body).text, 'Não deu para abrir o pagamento. Tente de novo.');
  }
});

test('a checkout opens only with a client secret and a valid code', () => {
  const code = '0123456789abcdefghijKL';
  assert.deepEqual(readOpened(200, { clientSecret: 'cs_1', code }), { clientSecret: 'cs_1', code });
  assert.equal(readOpened(200, { clientSecret: 'cs_1' }), null);
  assert.equal(readOpened(200, { clientSecret: '', code }), null);
  assert.equal(readOpened(409, { clientSecret: 'cs_1', code }), null);
  assert.equal(readOpened(200, null), null);
});

test('order answers are recognized by their state', () => {
  assert.ok(isOrderAnswer({ state: 'pending' }));
  assert.ok(isOrderAnswer({ state: 'not_found' }));
  assert.ok(!isOrderAnswer({ error: 'server' }));
  assert.ok(!isOrderAnswer({ state: 'weird' }));
  assert.ok(!isOrderAnswer(null));
});

test('wait text: confirming first, waiting for Pix after 15 s', () => {
  assert.equal(waitText(0, PIX_HINT_AFTER_MS), 'Confirmando o pagamento…');
  assert.equal(waitText(14_999, PIX_HINT_AFTER_MS), 'Confirmando o pagamento…');
  assert.equal(waitText(15_000, PIX_HINT_AFTER_MS), 'Aguardando o Pix…');
  assert.equal(waitText(0, 0), 'Aguardando o Pix…');
});

test('poll schedule: pending keeps polling until the limit, then asks', () => {
  const pending = { state: 'pending' } as const;
  assert.deepEqual(afterPoll(pending, 0, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS), { kind: 'wait', text: 'Confirmando o pagamento…' });
  assert.deepEqual(afterPoll(pending, 16_000, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS), { kind: 'wait', text: 'Aguardando o Pix…' });
  assert.deepEqual(afterPoll(pending, WAIT_LIMIT_MS - 1, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS).kind, 'wait');
  assert.deepEqual(afterPoll(pending, WAIT_LIMIT_MS, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS), { kind: 'ask' });
  // "Já fiz o pagamento": 2 more minutes, then the button again.
  assert.equal(afterPoll(pending, 0, RETRY_LIMIT_MS, 0).kind, 'wait');
  assert.equal(afterPoll(pending, RETRY_LIMIT_MS, RETRY_LIMIT_MS, 0).kind, 'ask');
});

test('poll schedule: network errors are skipped, still bounded by the limit', () => {
  assert.equal(afterPoll(null, 4_000, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS).kind, 'wait');
  assert.equal(afterPoll(null, WAIT_LIMIT_MS, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS).kind, 'ask');
});

test('poll schedule: paid shows the clips, the other states end the wait and drop the code', () => {
  const paid: OrderAnswer = { state: 'paid', event: { name: 'E', slug: 'e' }, downloadUntil: '2026-12-11T12:00:00Z', email: 'a@b.c', items: [] };
  assert.deepEqual(afterPoll(paid, 0, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS), { kind: 'paid', answer: paid });
  for (const state of ['expired', 'refunded', 'not_found'] as const) {
    assert.deepEqual(afterPoll({ state }, 0, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS), { kind: 'over', answer: { state } });
  }
  const ended = { state: 'ended', email: 'a@b.c', event: { name: 'E', slug: 'e' }, downloadUntil: '2026-12-11T12:00:00Z' } as const;
  assert.equal(afterPoll(ended, 0, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS).kind, 'over');
});

test('the kept order: code and whether the payment was sent; a plain code from before counts as not sent', () => {
  const code = '0123456789abcdefghijKL';
  assert.equal(parseStored(null), null);
  assert.deepEqual(parseStored(code), { code, submitted: false });
  assert.deepEqual(parseStored(JSON.stringify({ code, submitted: true })), { code, submitted: true });
  assert.deepEqual(parseStored(JSON.stringify({ code, submitted: false })), { code, submitted: false });
  assert.deepEqual(parseStored(JSON.stringify({ code, submitted: 'yes' })), { code, submitted: false });
  assert.equal(parseStored(JSON.stringify({ code: 'short', submitted: true })), null);
  assert.equal(parseStored('{not json'), null);
  assert.equal(parseStored('null'), null);
});

test('resume: pending opens the wait only when the payment was sent', () => {
  const pending: OrderAnswer = { state: 'pending' };
  assert.equal(resumeAction(pending, true), 'panel');
  assert.equal(resumeAction(pending, false), 'none');
  const paid: OrderAnswer = { state: 'paid', event: { name: 'E', slug: 'e' }, downloadUntil: '2026-12-11T12:00:00Z', email: 'a@b.c', items: [] };
  assert.equal(resumeAction(paid, false), 'paid');
  assert.equal(resumeAction(paid, true), 'paid');
  for (const state of ['expired', 'refunded', 'not_found'] as const) {
    assert.equal(resumeAction({ state }, true), 'forget');
    assert.equal(resumeAction({ state }, false), 'forget');
  }
  assert.equal(resumeAction({ state: 'ended', event: { name: 'E', slug: 'e' }, downloadUntil: '2026-12-11T12:00:00Z', email: 'a@b.c' }, true), 'forget');
});

test('panel views: Stripe\'s form stays during the wait after its "done", and goes once the order shows', () => {
  assert.deepEqual(viewParts('pay'), { mount: true, wait: false, order: false });
  assert.deepEqual(viewParts('paying'), { mount: true, wait: true, order: false });
  assert.deepEqual(viewParts('wait'), { mount: false, wait: true, order: false });
  assert.deepEqual(viewParts('order'), { mount: false, wait: false, order: true });
});

test('closing the panel with an open order keeps the cart\'s way back', () => {
  assert.equal(linkOnClose(true, null, true), 'pending');
  assert.equal(linkOnClose(true, 'pending', true), 'pending');
  assert.equal(linkOnClose(true, 'paid', true), 'paid');
  assert.equal(linkOnClose(false, null, true), null);
  // Stripe's form closed before paying: no Pix exists, so nothing to check.
  assert.equal(linkOnClose(true, null, false), null);
});

test('keepPending never takes a paid order back to pending', () => {
  const code = 'A'.repeat(22);
  const now = new Date('2026-12-05T12:00:00Z');
  const base = { eventId: 'ev', eventSlug: 'e', eventName: 'E', submitted: true };
  const paid: Buyer = {
    email: null,
    orders: [{ code, eventId: 'ev', eventSlug: 'e', eventName: 'E', state: 'paid', downloadUntil: null, clipCount: 1, submitted: false, savedAt: now.toISOString() }],
  };
  assert.equal(keepPending(paid, code, base, now), paid);
  const fresh = keepPending({ email: null, orders: [] }, code, base, now);
  assert.equal(fresh.orders[0]?.state, 'pending');
  assert.equal(keepPending(fresh, code, { ...base, submitted: false }, now).orders[0]?.submitted, false);
});

test('an expired answer for a newer order leaves the paid order of the same event', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  const a = 'A'.repeat(22);
  const b = 'B'.repeat(22);
  const order = (code: string, state: 'paid' | 'pending', savedAt: string) =>
    ({ code, eventId: 'ev', eventSlug: 'e', eventName: 'E', state, downloadUntil: null, clipCount: null, submitted: false, savedAt }) as const;
  const buyer: Buyer = { email: null, orders: [order(b, 'paid', '2026-12-01T00:00:00Z'), order(a, 'pending', '2026-12-04T00:00:00Z')] };
  const next = applyAnswer(buyer, a, { state: 'expired' }, {}, now);
  assert.deepEqual(next.orders.map((o) => o.code), [b]);
});
