/**
 * What a cart of clips costs in a championship's gallery (Reprize Studio). Used by the page, to show the total as the
 * athlete picks, and by the checkout, which works it out again on the server from the database's prices: what the page
 * shows is never trusted.
 *
 * Rules (set per championship in the Studio):
 * - each clip costs `clipCents`; the clips bought one by one, from any game, together take the best discount tier
 *   their count reaches (3 clips 20% off, 6 clips 30% off…);
 * - a game whose every clip is in the cart can go as a whole game for `gameCents` (the game's own price, or the
 *   championship's), when that is cheaper; the cart always takes the cheapest way.
 */
export type Tier = { min: number; pct: number };
export type Prices = { clipCents: number; gameCents: number | null; tiers: Tier[] };
export type PricedGame = { id: string; clips: string[]; gameCents?: number | null };

export type Quote = {
  /** What is paid, in cents. */
  totalCents: number;
  /** What the clips would cost one by one, with no discount. */
  fullCents: number;
  /** Games bought whole. */
  wholeGames: string[];
  /** Clips bought one by one. */
  looseClips: string[];
  /** The tier the loose clips reached, if any. */
  tier: Tier | null;
};

export function bestTier(count: number, tiers: Tier[]): Tier | null {
  let best: Tier | null = null;
  for (const t of tiers) if (count >= t.min && (!best || t.pct > best.pct)) best = t;
  return best;
}

function looseCost(count: number, prices: Prices): number {
  const tier = bestTier(count, prices.tiers);
  return Math.round(count * prices.clipCents * (1 - (tier ? tier.pct : 0) / 100));
}

export function quote(picked: Iterable<string>, games: PricedGame[], prices: Prices): Quote {
  const chosen = new Set(picked);
  const full = games.filter((g) => g.clips.length > 0 && g.clips.every((c) => chosen.has(c)) && (g.gameCents ?? prices.gameCents));
  const inFull = new Set(full.flatMap((g) => g.clips));
  const alwaysLoose = [...chosen].filter((c) => !inFull.has(c));

  // Every way of taking the complete games whole or clip by clip (at most 2^10 ways; past 10 complete games the rest
  // go whole, which is what such a cart wants anyway).
  const tried = full.slice(0, 10);
  const forced = full.slice(10);
  let best: Quote | null = null;
  for (let mask = 0; mask < 1 << tried.length; mask++) {
    const whole = [...forced, ...tried.filter((_, i) => mask & (1 << i))];
    const loose = [...alwaysLoose, ...tried.filter((_, i) => !(mask & (1 << i))).flatMap((g) => g.clips)];
    const total = whole.reduce((sum, g) => sum + (g.gameCents ?? prices.gameCents ?? 0), 0) + looseCost(loose.length, prices);
    if (!best || total < best.totalCents) {
      best = {
        totalCents: total,
        fullCents: chosen.size * prices.clipCents,
        wholeGames: whole.map((g) => g.id),
        looseClips: loose,
        tier: bestTier(loose.length, prices.tiers),
      };
    }
  }
  return best ?? { totalCents: 0, fullCents: 0, wholeGames: [], looseClips: [], tier: null };
}

export function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** A game's price, the game's own or the championship's; null when the game is not sold whole. */
export function gamePriceOf(game: PricedGame, prices: Prices): number | null {
  return game.gameCents ?? prices.gameCents ?? null;
}

/**
 * The cart with each game completed whenever the whole game costs the same or less than what the cart already pays
 * (4 clips at R$ 4,99 are R$ 19,96; the whole game is R$ 19,90). `keep`: games the buyer chose to keep clip by clip.
 * `completed`: the games that were completed, in the games' order.
 */
export function completeGames(
  picked: Iterable<string>,
  games: PricedGame[],
  prices: Prices,
  keep: ReadonlySet<string> = new Set(),
): { picked: Set<string>; completed: string[] } {
  const cart = new Set(picked);
  const completed: string[] = [];
  for (const g of games) {
    if (keep.has(g.id) || gamePriceOf(g, prices) === null || g.clips.length === 0) continue;
    const have = g.clips.filter((c) => cart.has(c)).length;
    if (have === 0 || have === g.clips.length) continue;
    const now = quote(cart, games, prices).totalCents;
    const whole = new Set([...cart, ...g.clips]);
    if (quote(whole, games, prices).totalCents <= now) {
      for (const c of g.clips) cart.add(c);
      completed.push(g.id);
    }
  }
  return { picked: cart, completed };
}

export type GameOffer = { game: string; extraCents: number; clips: number };

/**
 * The game the cart is closest to completing, when the rest of it costs at most one clip more: "Por mais R$ 4,93,
 * leve os 13 clipes". Null when no game is that close.
 */
export function gameOffer(
  picked: Iterable<string>,
  games: PricedGame[],
  prices: Prices,
  keep: ReadonlySet<string> = new Set(),
): GameOffer | null {
  const cart = new Set(picked);
  const now = quote(cart, games, prices).totalCents;
  let best: GameOffer | null = null;
  for (const g of games) {
    if (keep.has(g.id) || gamePriceOf(g, prices) === null) continue;
    const have = g.clips.filter((c) => cart.has(c)).length;
    if (have === 0 || have === g.clips.length) continue;
    const extra = quote(new Set([...cart, ...g.clips]), games, prices).totalCents - now;
    if (extra > 0 && extra <= prices.clipCents && (!best || extra < best.extraCents)) {
      best = { game: g.id, extraCents: extra, clips: g.clips.length };
    }
  }
  return best;
}
