/**
 * A game's scoreboard on the event page (design: docs/superpowers/specs/2026-12-05-event-page-mobile-design.md):
 * the whole-game offer on top, then the phase and the two teams face to face. Pure: numbers and HTML only, so the
 * page script (event-gallery.ts) renders it and node --test checks it.
 */
import { money, quote, type Prices, type PricedGame } from '../data/pricing.ts';

export type BoardGame = PricedGame & { name: string; round: string | null; court: string | null; teams: string[] };
export type GameOffer = { gameCents: number; looseCents: number; pct: number; clipCount: number };

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** "LO" for Lobos, "SC" for São Caetano: the badge of a team on the scoreboard. */
export const initials = (t: string) => {
  const words = t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
};

/** "Quadra A" (a court saved as just "A" reads as a court). */
export const courtOf = (g: { court: string | null } | undefined) =>
  !g?.court ? '' : /quadra|court/i.test(g.court) ? g.court : `Quadra ${g.court}`;

/**
 * The whole game against its clips bought loose (with the event's quantity discount, as the cart would price them).
 * None when the game has no price of its own or the event's, has no clips, or is not cheaper whole.
 */
export function gameOffer(game: BoardGame, prices: Prices): GameOffer | null {
  const gameCents = game.gameCents ?? prices.gameCents;
  if (!gameCents || game.clips.length === 0) return null;
  const looseCents = quote(game.clips, [], prices).totalCents;
  if (looseCents <= gameCents) return null;
  return { gameCents, looseCents, pct: Math.round((1 - gameCents / looseCents) * 100), clipCount: game.clips.length };
}

/** "Fase de grupos · Quadra A": never the teams (they sit right under it); the clip count only without an offer. */
export function phaseLine(game: BoardGame, offer: GameOffer | null): string {
  return [game.round, courtOf(game), offer ? null : plural(game.clips.length, 'clipe', 'clipes')].filter(Boolean).join(' · ');
}

export function boardHtml(game: BoardGame, offer: GameOffer | null, clipCents: number): string {
  const teams = (game.teams ?? []).map((t) => t.trim()).filter(Boolean);
  const phase = phaseLine(game, offer);
  const strip = offer
    ? `<div class="board-offer"><span class="offer-text"><small>Jogo inteiro · ${plural(offer.clipCount, 'clipe', 'clipes')}</small><span><b>${money(offer.gameCents)}</b> <s>${money(offer.looseCents)}</s>${
        offer.pct >= 10 ? ` <span class="offer-off">-${offer.pct}%</span>` : ''
      }</span></span><button type="button" class="offer-buy" data-whole="${esc(game.id)}" aria-pressed="false">Comprar jogo</button><p class="offer-each">Ou escolha individualmente: <b>${money(clipCents)} por clipe</b></p></div>`
    : '';
  const side = (t: string) =>
    `<span class="board-team"><span class="board-badge" aria-hidden="true">${esc(initials(t))}</span><span class="board-name">${esc(t)}</span></span>`;
  const heading =
    teams.length === 2
      ? `<h2 class="board-teams" aria-label="${esc(`${teams[0]} contra ${teams[1]}${phase ? `, ${phase}` : ''}`)}">${side(teams[0])}<span class="board-vs" aria-hidden="true">vs</span>${side(teams[1])}</h2>`
      : `<h2 class="board-title">${esc(game.name)}</h2>`;
  return `<div class="board">${strip}<div class="board-match">${phase ? `<span class="board-phase">${esc(phase)}</span>` : ''}${heading}</div></div>`;
}

/** Whether any game of the event is cheaper whole: the page's price line only then mentions the whole-game discount. */
export const hasGameOffer = (games: BoardGame[], prices: Prices): boolean => games.some((g) => gameOffer(g, prices) !== null);

/**
 * What a tap on "Comprar jogo" does. While a payment is opening it does nothing: a 2nd game would read "No carrinho"
 * without being in the payment that opens, and paying clears the cart.
 */
export function wholeGameTap(state: { allIn: boolean; opening: boolean }): 'add-and-open' | 'open' | 'ignore' {
  if (state.opening) return 'ignore';
  return state.allIn ? 'open' : 'add-and-open';
}
