/**
 * What the drawer "Seu carrinho" lists before paying: a line per whole game and a line per clip bought on its own,
 * in the page's order, with the total, what it would cost clip by clip, and the saving. Pure, tested in
 * cart-review.test.ts; the drawer itself is drawn by event-gallery.ts.
 */
import { quote, type PricedGame, type Prices } from '../data/pricing.ts';

export type ReviewLine =
  | { kind: 'game'; game: string; clips: number; cents: number; auto: boolean }
  | { kind: 'clip'; game: string; clip: string };

export type Review = {
  lines: ReviewLine[];
  totalCents: number;
  fullCents: number;
  savingCents: number;
  tierPct: number | null;
};

export function reviewOf(
  picked: Iterable<string>,
  games: PricedGame[],
  prices: Prices,
  auto: ReadonlySet<string> = new Set(),
  agreedCents: number | null = null,
): Review {
  const q = quote(picked, games, prices);
  const whole = new Set(q.wholeGames);
  const loose = new Set(q.looseClips);
  const lines: ReviewLine[] = [];
  for (const g of games) {
    if (whole.has(g.id)) {
      lines.push({ kind: 'game', game: g.id, clips: g.clips.length, cents: g.gameCents ?? prices.gameCents ?? 0, auto: auto.has(g.id) });
      continue;
    }
    for (const c of g.clips) if (loose.has(c)) lines.push({ kind: 'clip', game: g.id, clip: c });
  }
  const totalCents = agreedCents ?? q.totalCents;
  return {
    lines,
    totalCents,
    fullCents: q.fullCents,
    savingCents: Math.max(0, q.fullCents - totalCents),
    tierPct: q.tier ? q.tier.pct : null,
  };
}

/** "Pagar R$ 14,97" in the drawer's button. */
export function payLabel(totalText: string): string {
  return `Pagar ${totalText}`;
}
