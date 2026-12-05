// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { boardHtml, gameOffer, hasGameOffer, phaseLine, wholeGameTap, type BoardGame } from './game-board.ts';

// money() writes a no-break space after R$ (U+00A0): the regexes below use \s for it.
const prices = { clipCents: 499, gameCents: 1990, tiers: [] };
const game = (n: number, extra: Partial<BoardGame> = {}): BoardGame => ({
  id: 'g1',
  name: 'AEGB x Resenhudos',
  round: 'Fase de grupos',
  court: null,
  teams: ['AEGB', 'Resenhudos'],
  clips: Array.from({ length: n }, (_, i) => `c${i}`),
  gameCents: null,
  ...extra,
});

test('offer: 13 clips loose vs the whole game', () => {
  assert.deepEqual(gameOffer(game(13), prices), { gameCents: 1990, looseCents: 6487, pct: 69, clipCount: 13 });
});

test('offer: the game own price wins over the event price', () => {
  assert.equal(gameOffer(game(13, { gameCents: 2500 }), prices)?.gameCents, 2500);
});

test('offer: tiers lower the loose price it compares with', () => {
  const p = { ...prices, tiers: [{ min: 5, pct: 50 }] };
  assert.equal(gameOffer(game(10), p)?.looseCents, 2495);
});

test('offer: none when the whole game is not cheaper, or there is no game price', () => {
  assert.equal(gameOffer(game(4), { ...prices, tiers: [{ min: 2, pct: 10 }] }), null); // 1796 loose < 1990
  assert.equal(gameOffer(game(13), { ...prices, gameCents: null }), null);
  assert.equal(gameOffer(game(0), prices), null);
});

test('phase line: round and court, clips only without an offer', () => {
  assert.equal(phaseLine(game(13, { court: 'A' }), gameOffer(game(13), prices)), 'Fase de grupos · Quadra A');
  assert.equal(phaseLine(game(13), null), 'Fase de grupos · 13 clipes');
  assert.equal(phaseLine(game(1, { round: null }), null), '1 clipe');
});

test('board: versus with both names, phase without the team names', () => {
  const html = boardHtml(game(13), gameOffer(game(13), prices), 499);
  assert.match(html, /class="board-vs"/);
  assert.match(html, />AEGB</);
  assert.match(html, />Resenhudos</);
  assert.doesNotMatch(html.match(/<span class="board-phase">[^<]*/)![0], /AEGB/);
  assert.match(html, /data-whole="g1"/);
  assert.match(html, />Comprar jogo</);
  assert.match(html, /R\$\s19,90/);
  assert.match(html, /<s>R\$\s64,87<\/s>/);
  assert.match(html, />-69%</);
  // Spaces between the prices and the badge: a narrow phone wraps them instead of hiding the badge under the button.
  assert.match(html, /<\/b> <s>.*<\/s> <span class="offer-off">/);
  assert.match(html, /Ou escolha individualmente: <b>R\$\s4,99 por clipe<\/b>/);
});

test('board: no strip without an offer; solo layout without two teams', () => {
  const solo = boardHtml(game(25, { name: 'Torneio de 3 pontos', round: null, teams: ['', 'X'] }), null, 499);
  assert.doesNotMatch(solo, /board-offer|board-vs/);
  assert.match(solo, /<h2 class="board-title">Torneio de 3 pontos<\/h2>/);
});

test('board: escapes names', () => {
  const html = boardHtml(game(2, { teams: ['A<b>&', 'B"'] }), null, 499);
  assert.match(html, /A&lt;b&gt;&amp;/);
  assert.doesNotMatch(html, /A<b>/);
});

test('board: no badge under 10 % off', () => {
  // 2495 loose vs 2400 for the game: 4 % off.
  assert.doesNotMatch(boardHtml(game(5), gameOffer(game(5), { ...prices, gameCents: 2400 }), 499), /offer-off/);
});

test('price line: promises a whole-game discount only when some game has one', () => {
  assert.equal(hasGameOffer([game(13)], prices), true);
  // 4 clips of R$ 4,99 (R$ 19,96) against R$ 19,90: not worth promising.
  assert.equal(hasGameOffer([game(4)], { ...prices, tiers: [{ min: 2, pct: 10 }] }), false);
  assert.equal(hasGameOffer([game(13)], { ...prices, gameCents: null }), false);
});

test('Comprar jogo: adds and opens; only opens when in the cart; ignored while the payment opens', () => {
  assert.equal(wholeGameTap({ allIn: false, opening: false }), 'add-and-open');
  assert.equal(wholeGameTap({ allIn: true, opening: false }), 'open');
  // A 2nd game tapped while the 1st one's payment loads would show "No carrinho" but not be in that payment.
  assert.equal(wholeGameTap({ allIn: false, opening: true }), 'ignore');
  assert.equal(wholeGameTap({ allIn: true, opening: true }), 'ignore');
});
