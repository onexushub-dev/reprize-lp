// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { BuyerOrder } from './buyer-store.ts';
import { boughtOn, clipCountText, MY_CLIPS_COPY, openOrderCode, pendingCodes, rowModel } from './my-clips-model.ts';

const NOW = new Date('2026-12-05T15:00:00Z');
const codeOf = (n: number) => String(n).padStart(22, '0');
const order = (over: Partial<BuyerOrder> = {}): BuyerOrder => ({
  code: codeOf(1),
  eventId: 'e1',
  eventSlug: 'camp-devl',
  eventName: 'Camp DEVL',
  state: 'paid',
  downloadUntil: '2026-12-12T12:18:00Z',
  clipCount: 2,
  submitted: true,
  savedAt: '2026-12-05T12:00:00Z',
  ...over,
});

test('clip count: singular, plural, unknown', () => {
  assert.equal(clipCountText(1), '1 clipe');
  assert.equal(clipCountText(2), '2 clipes');
  assert.equal(clipCountText(0), '0 clipes');
  assert.equal(clipCountText(null), null);
});

test('bought on: dd/mm in São Paulo time', () => {
  assert.equal(boughtOn('2026-12-05T12:00:00Z'), 'comprado em 05/12');
  // 02:00 UTC on the 6th is still the 5th in São Paulo (UTC-3).
  assert.equal(boughtOn('2026-12-06T02:00:00Z'), 'comprado em 05/12');
  assert.equal(boughtOn('not a date'), null);
});

test('a paid row: name, count and date, green Pago, deadline in São Paulo time', () => {
  assert.deepEqual(rowModel(order(), NOW), {
    title: 'Camp DEVL',
    meta: '2 clipes · comprado em 05/12',
    label: 'Pago',
    paid: true,
    deadline: 'Baixe até 12/12 às 09:18',
  });
});

test('a row without a name says Pedido; without a count shows only the date', () => {
  const row = rowModel(order({ eventName: '', clipCount: null, state: 'pending', downloadUntil: null }), NOW);
  assert.equal(row.title, MY_CLIPS_COPY.untitled);
  assert.equal(row.title, 'Pedido');
  assert.equal(row.meta, 'comprado em 05/12');
  assert.equal(row.label, 'Aguardando pagamento');
  assert.equal(row.paid, false);
  assert.equal(row.deadline, null);
});

test('past its deadline a paid order reads Expirado, with no deadline line', () => {
  const row = rowModel(order({ downloadUntil: '2026-12-01T00:00:00Z' }), NOW);
  assert.equal(row.label, 'Expirado');
  assert.equal(row.paid, false);
  assert.equal(row.deadline, null);
});

test('refunded and ended rows are neutral', () => {
  assert.equal(rowModel(order({ state: 'refunded' }), NOW).label, 'Reembolsado');
  assert.equal(rowModel(order({ state: 'ended' }), NOW).label, 'Expirado');
  assert.equal(rowModel(order({ state: 'refunded' }), NOW).paid, false);
});

test('the newest Pago order starts open; none when nothing is Pago', () => {
  const orders = [
    order({ code: codeOf(1), savedAt: '2026-12-01T00:00:00Z' }),
    order({ code: codeOf(2), savedAt: '2026-12-04T00:00:00Z' }),
    order({ code: codeOf(3), savedAt: '2026-12-05T00:00:00Z', state: 'refunded' }),
    order({ code: codeOf(4), savedAt: '2026-12-05T01:00:00Z', downloadUntil: '2026-12-02T00:00:00Z' }),
  ];
  assert.equal(openOrderCode(orders, NOW), codeOf(2));
  assert.equal(openOrderCode([order({ state: 'pending' })], NOW), null);
  assert.equal(openOrderCode([], NOW), null);
});

test('pending codes are the ones refreshed on load', () => {
  const orders = [order({ code: codeOf(1), state: 'pending' }), order({ code: codeOf(2) }), order({ code: codeOf(3), state: 'pending' })];
  assert.deepEqual(pendingCodes(orders), [codeOf(1), codeOf(3)]);
});

test('the exact copy', () => {
  assert.equal(MY_CLIPS_COPY.you, 'Você: ');
  assert.equal(MY_CLIPS_COPY.signOut, 'Não é você? Sair');
  assert.equal(MY_CLIPS_COPY.empty, 'Os clipes que você comprar neste aparelho aparecem aqui.');
  assert.equal(MY_CLIPS_COPY.loadFailed, 'Não foi possível carregar o pedido agora. Tente de novo em instantes.');
  assert.equal(MY_CLIPS_COPY.otherDeviceTitle, 'Comprou em outro aparelho?');
  assert.equal(
    MY_CLIPS_COPY.otherDeviceText,
    'Procure no seu e-mail o recibo da Reprize, enviado pelo Stripe. O link dos seus clipes está nele. Abra o link neste aparelho e a compra aparece aqui.',
  );
  assert.equal(MY_CLIPS_COPY.gmailLabel, 'Abrir o Gmail');
  assert.equal(MY_CLIPS_COPY.gmailHref, 'https://mail.google.com/mail/u/0/#search/from%3Astripe.com+Reprize');
});
