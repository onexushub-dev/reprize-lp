/**
 * The event page's behavior (src/components/event-page.astro): the clips grid, which grows a page at a time as the
 * visitor scrolls (pictures and previews come from /api/events/clips); picking clips and whole games; the cart bar with
 * the event's discounts; the search by athlete (names never shown) and the filter by round; the clip player (window on
 * wide screens, full screen with swipe on phones, ?clipe=<id> in the address so a clip can be shared) with the switch
 * between Modo Foco: Bola and the original; a shield that blurs the pictures when a screenshot may be on its way; and,
 * before the event starts, the countdown with "Pôr na agenda".
 */
import { completeGames, gameOffer, gamePriceOf, money, quote, type Prices, type PricedGame, type Tier } from '../data/pricing';
import { reviewOf } from './cart-review';
import { loadCart, saveCart } from './cart-store';
import { openCheckout, resumeOrder } from './event-checkout';
import { track } from './funnel';

/** formats: what this clip is sold as, over its game's choice (null: as the game). */
type Clip = { id: string; game: string; n: number; of: number; seconds: number | null; formats?: 'both' | 'original' | 'focus' | null };
type Media = { id: string; cover: string | null; preview: string | null; previewOriginal: string | null };
/** formats: which files of the game's clips are offered (both, only the original, only the Modo Foco one), chosen in the Studio. */
type Game = PricedGame & { name: string; round: string | null; court: string | null; teams: string[]; formats?: 'both' | 'original' | 'focus' };
type Mode = 'focus' | 'original';
type Data = {
  eventId: string;
  slug: string;
  name: string;
  selling: boolean;
  prices: Prices;
  page: number;
  games: Game[];
  clips: Clip[];
  media: Media[];
  calendar: { starts: string; ends: string; place: string } | null;
};

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];
const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const wide = () => matchMedia('(min-width: 768px)').matches;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** "Lobos x Leão": the game's teams as the Studio saved them. */
/** "LO" for Lobos, "SC" for São Caetano: the badge of a team on the scoreboard. */
const initials = (t: string) => {
  const words = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
};
const teamsOf = (g: Game | undefined) => (g?.teams ?? []).filter(Boolean).join(' x ');
/** "Quadra A" (a court saved as just "A" reads as a court). */
const courtOf = (g: Game | undefined) => (!g?.court ? '' : /quadra|court/i.test(g.court) ? g.court : `Quadra ${g.court}`);
/** How many files a clip of a game sold this way brings. */
const filesOf = (f: 'both' | 'original' | 'focus' | undefined) => (f === 'original' || f === 'focus' ? 1 : 2);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string, inViewer = false) {
  const el = $(inViewer ? '[data-v-toast]' : '[data-toast]');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  // Restart the entrance animation.
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

async function share(url: string, title: string, inViewer = false) {
  if (navigator.share) {
    try {
      await navigator.share({ url, title });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copiado', inViewer);
  } catch {
    toast('Não deu para copiar o link', inViewer);
  }
}

/** The next discount the loose clips can reach, as a sentence ("Mais 1 clipe e você ganha 10% em todos"). */
function nudge(loose: number, tiers: Tier[], current: Tier | null): string {
  const next = [...tiers].sort((a, b) => a.min - b.min).find((t) => t.min > loose && t.pct > (current?.pct ?? 0));
  if (!next) return '';
  const missing = next.min - loose;
  return `Mais ${plural(missing, 'clipe', 'clipes')} e você ganha ${next.pct}% em todos`;
}

/**
 * Screenshots and screen recordings cannot be stopped by a web page; this only makes them harder: the pictures and the
 * player blur when the page loses the front (the capture tools of Windows and of phones' assistants take it), when a
 * capture key is pressed (Print Screen, ⌘⇧ on a Mac, the Windows key) and before printing; right click, dragging and
 * saving the media are off. The previews carry the watermark either way.
 */
function startShield() {
  const root = document.documentElement;
  let keys = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const on = () => root.classList.add('shield');
  const off = () => {
    if (!keys && document.hasFocus() && document.visibilityState === 'visible') root.classList.remove('shield');
  };
  const pulse = (ms: number) => {
    on();
    clearTimeout(timer);
    timer = setTimeout(off, ms);
  };
  addEventListener('blur', on);
  addEventListener('focus', () => setTimeout(off, 150));
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? on() : setTimeout(off, 150)));
  addEventListener('beforeprint', on);
  addEventListener('afterprint', () => setTimeout(off, 300));
  addEventListener('keydown', (e) => {
    if (e.key === 'PrintScreen' || e.key === 'Meta' || e.key === 'OS' || (e.metaKey && e.shiftKey)) {
      keys = true;
      on();
    }
  });
  // The Mac's capture tool (⌘⇧4, ⌘⇧5) takes the keys while it runs: the page never hears them let go. The first
  // move, click or touch on the page after it ends the blur. No timer: while the capture tool is open the blur stays,
  // however long it takes (the page hears no mouse while the crosshair or the ⌘⇧5 panel has it).
  const release = () => {
    if (!keys && !root.classList.contains('shield')) return;
    keys = false;
    clearTimeout(timer);
    timer = setTimeout(off, 400);
  };
  for (const name of ['pointermove', 'pointerdown', 'wheel', 'touchstart'] as const) addEventListener(name, release, { passive: true });
  addEventListener('keyup', (e) => {
    if (e.key === 'PrintScreen') {
      keys = false;
      pulse(2500);
      // A Print Screen copies the screen: leave something else in the clipboard.
      void navigator.clipboard?.writeText('').catch(() => {});
    } else if (keys && (e.key === 'Meta' || e.key === 'OS' || e.key === 'Shift')) {
      keys = false;
      pulse(1200);
    }
  });
  document.addEventListener('contextmenu', (e) => {
    if ((e.target as HTMLElement).closest('[data-protect], video, .clip-card')) e.preventDefault();
  });
  document.addEventListener('dragstart', (e) => {
    if ((e.target as HTMLElement).closest('[data-protect], .clip-card')) e.preventDefault();
  });
}

export function startEventPage() {
  const raw = document.getElementById('gallery-data')?.textContent;
  const data: Data | null = raw ? JSON.parse(raw) : null;
  if (!data) return;

  const pageUrl = `${location.origin}/eventos/${data.slug}`;
  $('[data-share-event]')?.addEventListener('click', () => share(pageUrl, data.name));
  startCountdown(data);
  if (!data.clips.length) return;
  startShield();

  const clips = new Map(data.clips.map((c) => [c.id, c]));
  const games = new Map(data.games.map((g) => [g.id, g]));
  const media = new Map(data.media.map((m) => [m.id, m]));
  // Every clip in the page's order: games in their order, clips in theirs.
  const all = data.games.flatMap((g) => g.clips.filter((id) => clips.has(id)));

  // The cart: kept on the device for 30 days, per event (cart-store.ts); clips the team removed meanwhile are dropped.
  // `chosen` are the clips picked one by one, `auto` the games completed because the whole game cost the same or
  // less, `keep` the games the buyer asked to keep clip by clip.
  const cartState = loadCart(data.eventId, (id) => clips.has(id), (id) => games.has(id));
  const picked = cartState.picked;
  const { chosen, auto, keep } = cartState;
  const priced = data.games as PricedGame[];
  const teamsLabel = (g: Game | undefined) => teamsOf(g) || g?.name || 'este jogo';

  const cart = $('[data-cart]');
  let current: Clip | null = null;
  // The server's total for this exact cart, after it answered `price_changed`: shown and sent until the cart changes.
  let agreed: { cart: string; cents: number } | null = null;
  const cartKey = () => [...picked].sort().join(',');
  const totalOf = (q: ReturnType<typeof quote>) => (agreed && agreed.cart === cartKey() ? agreed.cents : q.totalCents);

  function render() {
    $$('[data-pick]').forEach((b) => paintPick(b));
    for (const g of data!.games) paintWhole(g);
    const q = quote(picked, data!.games, data!.prices);
    if (cart) {
      // An order kept for this event leaves its link ("Ver meus clipes") in view even with the cart empty.
      const orderLink = !$('[data-order-link]', cart)?.hidden;
      cart.classList.toggle('translate-y-[120%]', picked.size === 0 && !orderLink);
      $('[data-cart-bar]', cart)?.toggleAttribute('hidden', picked.size === 0 && orderLink);
      const parts = [
        q.wholeGames.length ? plural(q.wholeGames.length, 'jogo inteiro', 'jogos inteiros') : null,
        q.looseClips.length ? plural(q.looseClips.length, 'clipe', 'clipes') : null,
      ].filter(Boolean);
      // Each clip brings the files its game is sold with: 2 (original + Modo Foco) or 1.
      const files = [...picked].reduce((n, id) => {
        const c = clips.get(id);
        return n + filesOf(c?.formats ?? games.get(c?.game ?? '')?.formats);
      }, 0);
      $('[data-cart-count]', cart)!.textContent = `${parts.join(' + ')} · ${plural(files, 'arquivo', 'arquivos')}`;
      const total = totalOf(q);
      $('[data-cart-total]', cart)!.textContent = money(total);
      $('[data-cart-full]', cart)!.textContent = q.fullCents > total ? money(q.fullCents) : '';
      $('[data-cart-off]', cart)!.textContent = q.tier ? ` · ${q.tier.pct}% off` : '';
      $('[data-cart-nudge]', cart)!.textContent = offerText() || nudge(q.looseClips.length, data!.prices.tiers, q.tier);
    }
    if (current) paintViewerCart(current, q);
    if (review?.open) paintReview();
    saveCart(data!.eventId, cartState);
  }

  /** "Por mais R$ 4,93, leve os 13 clipes de Lobos x Leão": the game the cart is closest to, or ''. */
  function offerText(): string {
    const o = gameOffer(picked, priced, data!.prices, keep);
    if (!o) return '';
    return `Por mais ${money(o.extraCents)}, leve os ${o.clips} clipes de ${teamsLabel(games.get(o.game))}`;
  }

  /** The scoreboard's "Jogo inteiro" button of a game, wherever it is drawn. */
  function paintWhole(g: Game) {
    const allIn = g.clips.length > 0 && g.clips.every((c) => picked.has(c));
    const price = gamePriceOf(g, data!.prices);
    $$(`[data-whole="${g.id}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', String(allIn));
      b.textContent = allIn
        ? 'Jogo inteiro no carrinho ✓'
        : `Jogo inteiro · ${plural(g.clips.length, 'clipe', 'clipes')} · ${money(price ?? 0)}`;
    });
  }

  /**
   * After a clip goes in: each game whose whole price is the same or less than its clips now goes in whole, and the
   * buyer is told why. Returns the completed games.
   */
  function completeCheaper(inViewer = false): string[] {
    const r = completeGames(picked, priced, data!.prices, keep);
    if (!r.completed.length) return [];
    for (const id of r.picked) picked.add(id);
    for (const g of r.completed) {
      auto.add(g);
      track('game_completed', { event: data!.slug });
    }
    const g = games.get(r.completed[0]!);
    const price = g ? gamePriceOf(g, data!.prices) : null;
    toast(`Ficou mais barato: o jogo inteiro (${plural(g?.clips.length ?? 0, 'clipe', 'clipes')}) por ${money(price ?? 0)}`, inViewer);
    return r.completed;
  }

  /** "Prefiro só os meus clipes": a completed game goes back to the clips the buyer picked, and stays so. */
  function keepClipByClip(gameId: string) {
    const g = games.get(gameId);
    if (!g) return;
    for (const c of g.clips) if (!chosen.has(c)) picked.delete(c);
    auto.delete(gameId);
    keep.add(gameId);
    render();
  }

  function paintPick(b: HTMLElement) {
    const on = picked.has(b.dataset.pick!);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Tirar do carrinho' : 'Pôr no carrinho');
    $('[data-plus]', b)?.toggleAttribute('hidden', on);
    $('[data-check]', b)?.toggleAttribute('hidden', !on);
    b.closest('[data-clip]')?.classList.toggle('is-picked', on);
  }

  function toggleClip(id: string, inViewer = false): boolean {
    const on = !picked.has(id);
    const gameId = clips.get(id)?.game ?? '';
    if (on) {
      picked.add(id);
      chosen.add(id);
      track('cart_add', { event: data!.slug });
      completeCheaper(inViewer);
    } else {
      picked.delete(id);
      chosen.delete(id);
      // Taking one clip out of a game completed for the buyer: they want their own clips, not the game.
      if (auto.has(gameId)) {
        keepClipByClip(gameId);
        return on;
      }
    }
    render();
    return on;
  }

  function toggleGame(id: string): boolean {
    const game = games.get(id);
    if (!game) return false;
    const allIn = game.clips.every((c) => picked.has(c));
    for (const c of game.clips) {
      if (allIn) {
        picked.delete(c);
        chosen.delete(c);
      } else {
        picked.add(c);
        chosen.add(c);
      }
    }
    auto.delete(id);
    keep.delete(id);
    if (!allIn) track('whole_game_add', { event: data!.slug });
    render();
    return !allIn;
  }

  // ---- Media: pictures and previews, a page at a time ---------------------------------------------------------------
  const asking = new Map<string, Promise<void>>();

  async function ensureMedia(ids: string[]): Promise<void> {
    const missing = ids.filter((id) => !media.has(id) && !asking.has(id));
    const waits = ids.map((id) => asking.get(id)).filter(Boolean) as Promise<void>[];
    if (missing.length) {
      const job = (async () => {
        for (let i = 0; i < missing.length; i += 48) {
          const part = missing.slice(i, i + 48);
          const response = await fetch(`/api/events/clips?event=${data!.eventId}&ids=${part.join(',')}`);
          if (!response.ok) throw new Error(String(response.status));
          const answer: { clips: Media[] } = await response.json();
          for (const m of answer.clips) media.set(m.id, m);
          // A clip the database did not answer (taken down meanwhile) shows without a picture.
          for (const id of part) if (!media.has(id)) media.set(id, { id, cover: null, preview: null, previewOriginal: null });
        }
      })();
      for (const id of missing) asking.set(id, job);
      job.finally(() => missing.forEach((id) => asking.delete(id))).catch(() => {});
      waits.push(job);
    }
    await Promise.all(waits);
  }

  // ---- The grid -----------------------------------------------------------------------------------------------------
  const grid = $('[data-grid]');
  const gridSkeleton = $('[data-grid-skeleton]');
  const gridMore = $('[data-grid-more]');
  const gridEnd = $('[data-grid-end]');
  const gridError = $('[data-grid-error]');
  let order = all;
  let shown = 0;
  let growing = false;
  let generation = 0;

  function gameArticle(g: Game): HTMLElement {
    let article = $(`[data-game="${g.id}"]`, grid!);
    if (article) return article;
    const roundInName = !!g.round && g.name.toLowerCase().includes(g.round.toLowerCase());
    const meta = [courtOf(g), plural(g.clips.length, 'clipe', 'clipes')].filter(Boolean).join(' · ');
    const teams = (g.teams ?? []).map((t) => t.trim()).filter(Boolean);
    const side = (t: string, i: number) =>
      `<div class="board-team${i ? ' is-b' : ''}"><span class="board-badge" aria-hidden="true">${esc(initials(t))}</span><span class="board-name${t.length > 22 ? ' is-longer' : t.length > 12 ? ' is-long' : ''}">${esc(t)}</span></div>`;
    article = document.createElement('article');
    article.className = 'mb-10';
    article.dataset.game = g.id;
    // The scoreboard: the 2 teams face to face, the phase, game and court between them. A game saved without 2 teams
    // shows its name there instead.
    const label = [g.round && !roundInName ? g.round : null, g.name].filter(Boolean).join(' · ');
    article.innerHTML = `<div class="board">${
      teams.length === 2
        ? `<h2 class="board-match" aria-label="${esc(`${teams[0]} contra ${teams[1]}, ${label}`)}">${side(teams[0], 0)}
<div class="board-mid"><span class="board-label">${esc(label)}</span><span class="board-vs">vs</span><span class="board-meta">${esc(meta)}</span></div>
${side(teams[1], 1)}</h2>`
        : `<div class="board-solo">${g.round && !roundInName ? `<span class="board-label">${esc(g.round)}</span>` : ''}<h2 class="board-title">${esc(g.name)}</h2>
${teams.length ? `<p class="board-teams">${esc(teams.join(' x '))}</p>` : ''}<span class="board-meta">${esc(meta)}</span></div>`
    }</div>${
      data!.selling && gamePriceOf(g, data!.prices) !== null
        ? `<button type="button" class="board-whole" aria-pressed="false" data-whole="${esc(g.id)}"></button>`
        : ''
    }<ul class="clip-grid mt-4" data-game-list></ul>`;
    grid!.append(article);
    paintWhole(g);
    return article;
  }

  function card(c: Clip): HTMLElement {
    const m = media.get(c.id);
    const li = document.createElement('li');
    li.className = 'clip-in relative';
    li.dataset.clip = c.id;
    li.innerHTML = `<button type="button" class="clip-card group border-line bg-surface relative block aspect-[9/16] w-full overflow-hidden rounded-xl border text-left" aria-label="Ver o clipe ${c.n} de ${c.of}" data-open="${c.id}">
<span class="absolute inset-0" data-protect>${
      m?.cover
        ? `<img src="${esc(m.cover)}" alt="" loading="lazy" decoding="async" draggable="false" class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.05]">`
        : '<span class="text-muted flex h-full items-center justify-center p-2 text-center text-xs">Prévia em breve</span>'
    }</span>
<span class="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" aria-hidden="true"></span>
${c.seconds ? `<span class="absolute bottom-1.5 left-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-bold text-white">${c.seconds} s</span>` : ''}
<span class="absolute top-1/2 left-1/2 flex size-10 -translate-x-1/2 -translate-y-1/2 scale-90 items-center justify-center rounded-full bg-black/55 opacity-0 backdrop-blur-sm transition-[opacity,transform] duration-200 group-hover:scale-100 group-hover:opacity-100" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="white"><path d="M8 5v14l11-7z"/></svg></span>
</button>${
      data!.selling
        ? `<button type="button" class="pick absolute top-1.5 right-1.5 flex size-8 items-center justify-center rounded-full border-2 border-white bg-black/55 text-white backdrop-blur-sm active:scale-90" aria-pressed="false" data-pick="${c.id}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" data-plus/><path d="M5 12.5l4.5 4.5L19 7.5" data-check hidden/></svg></button>`
        : ''
    }`;
    const pick = $('[data-pick]', li);
    if (pick) paintPick(pick);
    return li;
  }

  /** Shows the next page of the filtered clips (asking for their pictures first). */
  async function grow() {
    if (!grid || growing || shown >= order.length) return;
    growing = true;
    const gen = generation;
    const next = order.slice(shown, shown + data!.page);
    gridSkeleton?.classList.toggle('hidden', shown === 0);
    gridError?.classList.add('hidden');
    try {
      await ensureMedia(next);
      if (gen !== generation) return;
      if (shown === 0) grid.replaceChildren();
      for (const id of next) {
        const c = clips.get(id)!;
        $('[data-game-list]', gameArticle(games.get(c.game)!))!.append(card(c));
      }
      shown += next.length;
    } catch {
      if (gen === generation) gridError?.classList.remove('hidden');
    } finally {
      if (gen === generation) {
        growing = false;
        gridSkeleton?.classList.add('hidden');
        gridEnd?.classList.toggle('hidden', shown < order.length || order.length <= data!.page);
        // Still room on screen: the next page.
        if (gridMore && shown < order.length && gridError?.classList.contains('hidden') && gridMore.getBoundingClientRect().top < innerHeight + 800) {
          void grow();
        }
      }
    }
  }

  function restart() {
    generation++;
    growing = false;
    shown = 0;
    gridEnd?.classList.add('hidden');
    gridError?.classList.add('hidden');
    if (grid) {
      grid.style.opacity = '0.4';
      setTimeout(() => (grid.style.opacity = ''), 250);
    }
    if (order.length === 0) {
      grid?.replaceChildren();
      return;
    }
    void grow();
  }

  if (gridMore) {
    new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && grow(), { rootMargin: '800px' }).observe(gridMore);
  }
  $('[data-grid-retry]')?.addEventListener('click', () => grow());

  // ---- Search and rounds ------------------------------------------------------------------------------------------
  const input = $<HTMLInputElement>('[data-search]');
  const note = $('[data-search-note]');
  const busy = $('[data-search-busy]');
  const nothing = $('[data-nothing]');
  const initialNote = note?.textContent ?? '';
  let hits: Set<string> | null = null;
  let round = '';
  // A game picked from "Procure pelo seu jogo" when the name found nothing.
  let gameOnly: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asked = 0;
  const searchKey = `reprize-search-${data.eventId}`;
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function applyFilters() {
    order = all.filter(
      (id) =>
        (!hits || hits.has(id)) &&
        (!round || games.get(clips.get(id)!.game)?.round === round) &&
        (!gameOnly || clips.get(id)!.game === gameOnly),
    );
    nothing?.classList.toggle('hidden', !hits || order.length > 0);
    restart();
    return order.length;
  }

  /** A name the team did not tag: the games whose teams match a word of it, so the search never ends empty. */
  function showTeamGames(text: string) {
    const box = $('[data-nothing-games]');
    const list = $('[data-nothing-list]');
    if (!box || !list) return;
    const words = fold(text).split(/\s+/).filter((w) => w.length >= 3);
    const found = data!.games.filter((g) => {
      const where = fold([g.name, ...(g.teams ?? [])].join(' '));
      return words.some((w) => where.includes(w));
    });
    const shown = (found.length ? found : data!.games).slice(0, 8);
    list.replaceChildren(
      ...shown.map((g) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'border-line bg-surface hover:border-amber flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border px-4 py-2 text-left transition-colors';
        b.dataset.onlyGame = g.id;
        const name = document.createElement('span');
        name.className = 'font-extrabold';
        name.textContent = teamsLabel(g);
        const meta = document.createElement('span');
        meta.className = 'text-muted shrink-0 text-sm';
        meta.textContent = [g.round, plural(g.clips.length, 'clipe', 'clipes')].filter(Boolean).join(' · ');
        b.append(name, meta);
        li.append(b);
        return li;
      }),
    );
    box.classList.toggle('hidden', shown.length === 0);
  }

  function showOnlyGame(id: string) {
    const g = games.get(id);
    if (!g) return;
    hits = null;
    gameOnly = id;
    applyFilters();
    if (note) note.textContent = `Mostrando ${teamsLabel(g)}`;
    $('[data-grid]')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  }

  async function search(text: string) {
    const ask = ++asked;
    if (text.length < 2) {
      busy?.classList.add('hidden');
      if (note) note.textContent = initialNote;
      if (hits || gameOnly) {
        hits = null;
        gameOnly = null;
        applyFilters();
      }
      return;
    }
    busy?.classList.remove('hidden');
    try {
      const response = await fetch(`/api/events/search?event=${data!.eventId}&q=${encodeURIComponent(text)}`);
      const answer = await response.json();
      if (ask !== asked) return;
      const found: { clip_id: string; game_id: string }[] = answer.hits ?? [];
      hits = new Set(found.map((h) => h.clip_id));
      gameOnly = null;
      const count = applyFilters();
      if (count) {
        try {
          localStorage.setItem(searchKey, text);
        } catch {}
        $('[data-nothing-games]')?.classList.add('hidden');
      } else {
        showTeamGames(text);
      }
      track(count ? 'search_found' : 'search_empty', { event: data!.slug });
      const inGames = new Set(order.map((id) => clips.get(id)!.game)).size;
      if (note) {
        note.innerHTML = '';
        if (count) {
          const strong = document.createElement('strong');
          strong.className = 'text-paper';
          strong.textContent = count === 1 ? '1 clipe encontrado' : `${count} clipes encontrados`;
          note.append(strong, ` em ${plural(inGames, 'jogo', 'jogos')}`);
        }
      }
    } catch {
      if (ask === asked && note) note.textContent = 'A busca falhou. Tente de novo.';
    } finally {
      if (ask === asked) busy?.classList.add('hidden');
    }
  }

  input?.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => search(input.value.trim()), 250);
  });
  $('[data-search-form]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(timer);
    input?.blur();
    void search(input?.value.trim() ?? '');
  });
  $('[data-search-clear]')?.addEventListener('click', () => {
    if (input) input.value = '';
    try {
      localStorage.removeItem(searchKey);
    } catch {}
    void search('');
    input?.focus();
  });
  $('[data-nothing-list]')?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-only-game]');
    if (b) showOnlyGame(b.dataset.onlyGame!);
  });
  // The cover's "Achar meus clipes": straight to the search, keyboard open.
  $('[data-find-me]')?.addEventListener('click', () => {
    $('[data-search-form]')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    input?.focus({ preventScroll: true });
  });
  $$('[data-round]').forEach((chip) =>
    chip.addEventListener('click', () => {
      round = chip.dataset.round ?? '';
      $$('[data-round]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
      applyFilters();
    }),
  );

  // ---- Clip player ------------------------------------------------------------------------------------------------
  const viewer = $<HTMLDialogElement>('[data-viewer]');
  const videos: Record<Mode, HTMLVideoElement | null> = {
    focus: $<HTMLVideoElement>('[data-v-video="focus"]'),
    original: $<HTMLVideoElement>('[data-v-video="original"]'),
  };
  const poster = $<HTMLImageElement>('[data-v-poster]');
  const loading = $('[data-v-loading]');
  const menu = $('[data-v-menu]');
  const more = $('[data-v-more]');
  const seek = $<HTMLInputElement>('[data-v-seek]');
  const modes = $('[data-v-modes]');
  let mode: Mode = 'focus';
  let seeking = false;
  let showing = 0;

  const active = () => videos[mode];
  const formatsOf = (clip: Clip | null) => (clip ? (clip.formats ?? games.get(clip.game)?.formats ?? 'both') : 'both');
  const sourceOf = (m: Media | undefined, which: Mode) => {
    const f = formatsOf(current);
    if (which === 'focus') return f === 'original' ? null : (m?.preview ?? null);
    return f === 'focus' ? null : (m?.previewOriginal ?? null);
  };

  function paintViewerCart(clip: Clip, q = quote(picked, data!.games, data!.prices)) {
    const add = $('[data-v-add]');
    const on = picked.has(clip.id);
    if (add) {
      add.setAttribute('aria-pressed', String(on));
      $('[data-add-label]', add)!.textContent = on ? 'No carrinho' : 'Adicionar ao carrinho';
      const f = formatsOf(clip);
      const what = f === 'original' ? 'arquivo original' : f === 'focus' ? 'Modo Foco: Bola' : 'original + Modo Foco';
      $('[data-add-sub]', add)!.textContent = on
        ? f === 'original' ? 'Arquivo original' : f === 'focus' ? 'Modo Foco: Bola' : 'Original + Modo Foco: Bola'
        : `${money(data!.prices.clipCents)} · ${what}`;
      $('[data-add-cart]', add)?.toggleAttribute('hidden', on);
      $('[data-add-check]', add)?.toggleAttribute('hidden', !on);
    }
    $('[data-v-after]')?.classList.toggle('hidden', picked.size === 0);
    $('[data-v-unpick]')?.classList.toggle('hidden', !on);
    const game = games.get(clip.game);
    const whole = $('[data-v-whole]');
    const gameCents = game?.gameCents ?? data!.prices.gameCents;
    if (whole && game) {
      whole.classList.toggle('hidden', !gameCents);
      const allIn = game.clips.every((c) => picked.has(c));
      whole.setAttribute('aria-pressed', String(allIn));
      whole.textContent = allIn
        ? 'Jogo inteiro no carrinho ✓ · tirar'
        : wide()
          ? `Levar o jogo inteiro (${plural(game.clips.length, 'clipe', 'clipes')}) por ${money(gameCents ?? 0)}`
          : `Jogo inteiro · ${money(gameCents ?? 0)}`;
    }
    const n = $('[data-v-nudge]');
    if (n) {
      const text = picked.size ? offerText() || nudge(q.looseClips.length, data!.prices.tiers, q.tier) : '';
      const have = picked.size ? `Você já tem ${plural(picked.size, 'clipe', 'clipes')}. ` : '';
      n.textContent = text ? `${have}${text}.` : q.tier ? `${have}${q.tier.pct}% de desconto aplicado.` : '';
      n.classList.toggle('hidden', !n.textContent);
    }
  }

  function setPlayIcon() {
    const v = active();
    const paused = !v || v.paused;
    $('[data-pause]')?.toggleAttribute('hidden', paused);
    $('[data-resume]')?.toggleAttribute('hidden', !paused);
    $('[data-v-play]')?.setAttribute('aria-label', paused ? 'Tocar' : 'Pausar');
  }

  function paintModes(m: Media | undefined) {
    modes?.setAttribute('data-mode', mode);
    $$<HTMLButtonElement>('[data-v-mode]').forEach((b) => {
      const which = b.dataset.vMode as Mode;
      const can = !!sourceOf(m, which);
      if (b.getAttribute('role') === 'radio') {
        b.setAttribute('aria-checked', String(which === mode));
        b.disabled = !can && which !== mode;
        b.title = can ? '' : 'Prévia desta versão em breve';
      } else {
        b.setAttribute('aria-current', String(which === mode));
      }
    });
  }

  /** Loads one of the 2 previews into its player (the other one quietly, ready for the switch). */
  function load(which: Mode, src: string | null, play: boolean) {
    const v = videos[which];
    if (!v) return;
    if (!src) {
      v.removeAttribute('src');
      v.load();
      return;
    }
    if (v.getAttribute('src') !== src) {
      v.preload = play ? 'auto' : 'metadata';
      v.src = src;
    }
    if (play) void v.play().catch(() => setPlayIcon());
    else v.pause();
  }

  /** Switches between Modo Foco and the original at the same moment of the play, with a cross-fade. */
  async function setMode(next: Mode) {
    if (next === mode || !current) return;
    const m = media.get(current.id);
    const src = sourceOf(m, next);
    if (!src) {
      toast('A prévia desta versão ainda não está pronta', true);
      return;
    }
    const from = active();
    const to = videos[next];
    if (!to) return;
    const at = from && from.duration ? from.currentTime / from.duration : 0;
    const wasPlaying = !!from && !from.paused;
    mode = next;
    paintModes(m);
    const ask = showing;
    load(next, src, false);
    to.preload = 'auto';
    const wait = (events: string[]) =>
      new Promise<void>((done) => {
        const ready = () => done();
        for (const e of events) to.addEventListener(e, ready, { once: true });
        setTimeout(ready, 8000);
      });
    if (to.readyState < 3) loading?.classList.remove('hidden');
    if (to.readyState < 1) await wait(['loadedmetadata', 'error']);
    if (ask !== showing || mode !== next) return;
    if (to.duration) to.currentTime = at * to.duration;
    if (to.readyState < 3 || to.seeking) await wait(['canplay', 'seeked', 'error']);
    if (ask !== showing || mode !== next) return;
    if (wasPlaying || !from) await to.play().catch(() => {});
    loading?.classList.add('hidden');
    to.classList.add('is-on');
    from?.classList.remove('is-on');
    setTimeout(() => {
      if (mode === next) from?.pause();
    }, 320);
    setPlayIcon();
  }

  function show(clip: Clip) {
    current = clip;
    const f = formatsOf(clip);
    if (f === 'original') mode = 'original';
    if (f === 'focus') mode = 'focus';
    viewer?.toggleAttribute('data-only-original', f === 'original');
    viewer?.toggleAttribute('data-only-focus', f === 'focus');
    const files = $('[data-v-files]');
    if (files) {
      files.textContent =
        f === 'original' ? 'este clipe · arquivo original' : f === 'focus' ? 'este clipe · Modo Foco: Bola' : 'este clipe · 2 arquivos';
    }
    // The notes under the player speak of one file or of two, as the game is sold.
    const one = f !== 'both';
    const quality = $('[data-v-note-quality]');
    if (quality) {
      quality.textContent = `A prévia tem qualidade reduzida para carregamento rápido no site. ${
        one ? 'O arquivo que você compra vem' : 'Os arquivos que você compra vêm'
      } em alta qualidade.`;
    }
    const sound = $('[data-v-note-sound]');
    if (sound) sound.textContent = one ? 'O arquivo vem com o som original da gravação.' : 'Os arquivos vêm com o som original da gravação.';
    const corner = $('[data-v-corner]');
    if (corner) corner.textContent = one ? 'Você recebe o arquivo em alta qualidade.' : 'Você recebe os arquivos em alta qualidade.';
    const receive = $('[data-v-receive-title]');
    if (receive) {
      receive.textContent =
        f === 'original' ? 'O que você recebe: o arquivo original do clipe'
        : f === 'focus' ? 'O que você recebe: o clipe no Modo Foco: Bola'
        : 'O que você recebe: 2 arquivos por clipe';
    }
    showing++;
    const ask = showing;
    const game = games.get(clip.game);
    const roundInName = !!game?.round && !!game?.name.toLowerCase().includes(game.round.toLowerCase());
    $('[data-v-eyebrow]')!.textContent = (roundInName ? '' : game?.round) || 'Clipe';
    $('[data-v-title]')!.textContent = game?.name ?? '';
    $('[data-v-meta]')!.textContent = [teamsOf(game), courtOf(game), `Clipe ${clip.n} de ${clip.of}`, clip.seconds ? `${clip.seconds} s` : null]
      .filter(Boolean)
      .join(' · ');
    const link = `${pageUrl}?clipe=${clip.id}`;
    const wa = $<HTMLAnchorElement>('[data-v-whatsapp]');
    if (wa) wa.href = `https://wa.me/?text=${encodeURIComponent(`Clipe de ${data!.name}\n${link}`)}`;
    const remove = $<HTMLAnchorElement>('[data-v-remove]');
    if (remove) {
      remove.href = `mailto:contato@reprizeapp.com?subject=${encodeURIComponent('Pedido de remoção de clipe')}&body=${encodeURIComponent(
        `Quero pedir a remoção deste clipe:\n${link}\n\nMotivo:`,
      )}`;
    }
    const i = order.indexOf(clip.id);
    $('[data-v-prev]')?.toggleAttribute('disabled', i <= 0);
    $('[data-v-next]')?.toggleAttribute('disabled', i === -1 || i >= order.length - 1);
    history.replaceState(null, '', `?clipe=${clip.id}`);
    paintViewerCart(clip);

    // The media: from the page's memory, or asked now (a shared link, or a clip further down than the grid has come).
    for (const v of Object.values(videos)) {
      v?.pause();
      v?.classList.remove('is-on');
    }
    if (seek) {
      seek.value = '0';
      seek.style.setProperty('--p', '0%');
    }
    $('[data-v-time]')!.textContent = clip.seconds ? `0:00 / ${clock(clip.seconds)}` : '0:00';
    loading?.classList.remove('hidden');
    $('[data-v-nopreview]')?.classList.add('hidden');
    const m0 = media.get(clip.id);
    if (poster) {
      poster.src = m0?.cover ?? '';
      poster.hidden = !m0?.cover;
    }
    void ensureMedia([clip.id])
      .then(() => {
        if (ask !== showing) return;
        const m = media.get(clip.id);
        if (poster && m?.cover && poster.getAttribute('src') !== m.cover) {
          poster.src = m.cover;
          poster.hidden = false;
        }
        $$('[data-v-thumb]').forEach((t) => (t.style.backgroundImage = m?.cover ? `url("${m.cover}")` : ''));
        // The original's picture: a frame of its preview (the cover is the vertical one).
        const wideThumb = $('[data-v-thumb-original]');
        if (wideThumb) {
          const src = m?.previewOriginal ? `${m.previewOriginal}#t=1` : '';
          const old = $<HTMLVideoElement>('video', wideThumb);
          if (!src) wideThumb.replaceChildren();
          else if (old?.getAttribute('src') !== src) {
            const frame = document.createElement('video');
            frame.muted = true;
            frame.playsInline = true;
            frame.preload = 'metadata';
            frame.disablePictureInPicture = true;
            frame.setAttribute('src', src);
            wideThumb.replaceChildren(frame);
          }
        }
        if (!sourceOf(m, mode)) mode = sourceOf(m, 'focus') ? 'focus' : 'original';
        paintModes(m);
        const src = sourceOf(m, mode);
        if (!src) {
          loading?.classList.add('hidden');
          $('[data-v-nopreview]')?.classList.remove('hidden');
          return;
        }
        load(mode, src, true);
        active()?.classList.add('is-on');
        // The other version, ready for the switch.
        const other: Mode = mode === 'focus' ? 'original' : 'focus';
        load(other, sourceOf(m, other), false);
        setPlayIcon();
        // The neighbours' pictures and previews, so going on is instant.
        const at = order.indexOf(clip.id);
        void ensureMedia(order.slice(Math.max(0, at - 2), at + 4)).catch(() => {});
      })
      .catch(() => {
        if (ask !== showing) return;
        loading?.classList.add('hidden');
        $('[data-v-nopreview]')?.classList.remove('hidden');
      });
  }

  function open(id: string) {
    const clip = clips.get(id);
    if (!clip || !viewer) return;
    show(clip);
    track('clip_open', { event: data!.slug });
    if (!viewer.open) {
      viewer.showModal();
      document.documentElement.style.overflow = 'hidden';
    }
  }

  function step(by: number) {
    if (!current) return;
    const next = order[order.indexOf(current.id) + by];
    if (next) {
      const box = $('.viewer-stage');
      if (box && !reduceMotion()) {
        box.animate([{ opacity: 0.2, transform: `translateY(${by * 24}px)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
      }
      show(clips.get(next)!);
    } else {
      toast(by > 0 ? 'Este é o último clipe' : 'Este é o primeiro clipe', true);
    }
  }

  function closeViewer() {
    viewer?.close();
  }

  function goToCart() {
    closeViewer();
    $<HTMLButtonElement>('[data-cart-buy]')?.click();
  }

  viewer?.addEventListener('close', () => {
    for (const v of Object.values(videos)) v?.pause();
    current = null;
    showing++;
    menu?.classList.add('hidden');
    document.documentElement.style.overflow = '';
    history.replaceState(null, '', location.pathname);
  });
  // A click on the backdrop (outside the window) closes it.
  viewer?.addEventListener('click', (e) => {
    if (e.target === viewer) closeViewer();
  });
  viewer?.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      step(-1);
    } else if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') {
      e.preventDefault();
      togglePlay();
    }
  });

  // Phones: swipe up for the next clip, down for the previous one.
  let touchY: number | null = null;
  const stage = $('[data-v-media]');
  stage?.addEventListener('touchstart', (e) => (touchY = (e.target as HTMLElement).closest('input, button') ? null : (e.touches[0]?.clientY ?? null)), {
    passive: true,
  });
  stage?.addEventListener(
    'touchend',
    (e) => {
      if (touchY === null) return;
      const dy = (e.changedTouches[0]?.clientY ?? touchY) - touchY;
      touchY = null;
      if (Math.abs(dy) > 60) step(dy < 0 ? 1 : -1);
    },
    { passive: true },
  );

  function togglePlay() {
    const v = active();
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  }

  for (const [which, v] of Object.entries(videos) as [Mode, HTMLVideoElement | null][]) {
    if (!v) continue;
    const mine = () => which === mode;
    v.addEventListener('playing', () => {
      if (!mine()) return;
      loading?.classList.add('hidden');
      // The picture behind is the vertical one: with a video showing, the stage stays black around it.
      if (poster) poster.hidden = true;
    });
    v.addEventListener('canplay', () => mine() && !v.paused && loading?.classList.add('hidden'));
    v.addEventListener('waiting', () => mine() && loading?.classList.remove('hidden'));
    v.addEventListener('error', () => {
      if (!mine() || !v.getAttribute('src')) return;
      loading?.classList.add('hidden');
      $('[data-v-nopreview]')?.classList.remove('hidden');
    });
    v.addEventListener('play', () => mine() && setPlayIcon());
    v.addEventListener('pause', () => mine() && setPlayIcon());
    v.addEventListener('timeupdate', () => {
      if (!mine() || !v.duration) return;
      const p = v.currentTime / v.duration;
      if (seek && !seeking) {
        seek.value = String(Math.round(p * 1000));
        seek.style.setProperty('--p', `${p * 100}%`);
      }
      $('[data-v-time]')!.textContent = `${clock(v.currentTime)} / ${clock(v.duration)}`;
    });
  }
  // Going through the clip: drag the bar (or tap it); the play goes on from there.
  seek?.addEventListener('input', () => {
    seeking = true;
    const v = active();
    const p = Number(seek.value) / 1000;
    seek.style.setProperty('--p', `${p * 100}%`);
    if (v?.duration) {
      v.currentTime = p * v.duration;
      $('[data-v-time]')!.textContent = `${clock(v.currentTime)} / ${clock(v.duration)}`;
    }
  });
  seek?.addEventListener('change', () => (seeking = false));
  seek?.addEventListener('pointerup', () => (seeking = false));
  $('[data-v-play]')?.addEventListener('click', togglePlay);
  $('.viewer-stage')?.addEventListener('click', togglePlay);
  $$<HTMLElement>('[data-v-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.vMode as Mode)));
  $('[data-v-close]')?.addEventListener('click', closeViewer);
  $('[data-v-prev]')?.addEventListener('click', () => step(-1));
  $('[data-v-next]')?.addEventListener('click', () => step(1));
  more?.addEventListener('click', () => {
    const hidden = menu?.classList.toggle('hidden');
    more.setAttribute('aria-expanded', String(!hidden));
  });
  $('[data-v-copy]')?.addEventListener('click', async () => {
    menu?.classList.add('hidden');
    if (!current) return;
    try {
      await navigator.clipboard.writeText(`${pageUrl}?clipe=${current.id}`);
      toast('Link do clipe copiado', true);
    } catch {
      toast('Não deu para copiar o link', true);
    }
  });
  $('[data-v-add]')?.addEventListener('click', () => {
    if (!current) return;
    const add = $('[data-v-add]')!;
    if (picked.has(current.id)) {
      // Already in: the button says so; removing is its own button, next to the way to the cart.
      toast('Este clipe já está no carrinho', true);
      return;
    }
    const id = current.id;
    const completedBefore = auto.size;
    toggleClip(id, true);
    add.classList.remove('pop');
    void add.offsetWidth;
    add.classList.add('pop');
    // The whole game just went in: its toast says why, and there is no next clip to pick in it.
    if (auto.size > completedBefore) return;
    const next = order[order.indexOf(id) + 1];
    if (!next) {
      toast(`Adicionado · ${plural(picked.size, 'clipe', 'clipes')} no carrinho`, true);
      return;
    }
    // Adding moves on to the next clip by itself: one tap a clip.
    toast(`Adicionado · ${plural(picked.size, 'clipe', 'clipes')} · indo para o próximo`, true);
    setTimeout(() => {
      if (current?.id === id && viewer?.open) step(1);
    }, 700);
  });
  $('[data-v-unpick]')?.addEventListener('click', () => {
    if (!current || !picked.has(current.id)) return;
    toggleClip(current.id);
    toast('Tirado do carrinho', true);
  });
  $('[data-v-go]')?.addEventListener('click', goToCart);
  $('[data-v-whole]')?.addEventListener('click', () => {
    if (!current) return;
    const on = toggleGame(current.game);
    toast(on ? 'Jogo inteiro no carrinho' : 'Jogo tirado do carrinho', true);
  });

  // ---- Clicks on the page ----------------------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const pick = target.closest<HTMLElement>('[data-pick]');
    if (pick) {
      const on = toggleClip(pick.dataset.pick!);
      if (on && !reduceMotion()) pick.animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 250, easing: 'ease-out' });
      return;
    }
    const whole = target.closest<HTMLElement>('[data-whole]');
    if (whole) {
      const on = toggleGame(whole.dataset.whole!);
      toast(on ? 'Jogo inteiro no carrinho' : 'Jogo tirado do carrinho');
      return;
    }
    const openBtn = target.closest<HTMLElement>('[data-open]');
    if (openBtn) {
      open(openBtn.dataset.open!);
      return;
    }
    if (target.closest('[data-cart-clear]')) {
      clearCart();
      render();
      toast('Carrinho limpo');
    }
    if (menu && !menu.classList.contains('hidden') && !target.closest('[data-v-menu]') && !target.closest('[data-v-more]')) {
      menu.classList.add('hidden');
    }
  });

  // ---- The cart drawer "Seu carrinho": what goes in, one offer, the total, and the payment's button. ---------------
  const review = $<HTMLDialogElement>('[data-review]');
  const reviewMessage = $('[data-review-message]', review ?? document);
  const sayInReview = (text: string | null) => {
    if (!reviewMessage) return;
    reviewMessage.textContent = text ?? '';
    reviewMessage.classList.toggle('hidden', !text);
  };

  function clearCart() {
    picked.clear();
    chosen.clear();
    auto.clear();
    keep.clear();
  }

  /** Each clip brings the files its game is sold with: 2 (original + Modo Foco) or 1. */
  function filesCount(): number {
    return [...picked].reduce((n, id) => {
      const c = clips.get(id);
      return n + filesOf(c?.formats ?? games.get(c?.game ?? '')?.formats);
    }, 0);
  }

  function thumb(ids: string[]): HTMLElement {
    const box = document.createElement('span');
    box.className = 'bg-line relative block h-[72px] w-[44px] shrink-0 overflow-hidden rounded-lg';
    box.setAttribute('data-protect', '');
    const cover = ids.map((id) => media.get(id)?.cover).find(Boolean);
    if (cover) {
      const img = document.createElement('img');
      img.src = cover;
      img.alt = '';
      img.draggable = false;
      img.className = 'size-full object-cover';
      box.append(img);
    }
    return box;
  }

  function reviewRow(ids: string[], title: string, sub: string, price: string | null, removeLabel: string, remove: Record<string, string>) {
    const li = document.createElement('li');
    li.className = 'border-line flex items-center gap-3 border-b py-2.5 last:border-b-0';
    const names = document.createElement('span');
    names.className = 'min-w-0 flex-1';
    const t = document.createElement('span');
    t.className = 'block truncate font-extrabold';
    t.textContent = title;
    const s = document.createElement('span');
    s.className = 'text-muted block truncate text-sm';
    s.textContent = sub;
    names.append(t, s);
    li.append(thumb(ids), names);
    if (price) {
      const p = document.createElement('span');
      p.className = 'shrink-0 font-extrabold';
      p.textContent = price;
      li.append(p);
    }
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'text-muted hover:text-paper border-line flex size-11 shrink-0 items-center justify-center rounded-full border';
    x.setAttribute('aria-label', removeLabel);
    for (const [k, v] of Object.entries(remove)) x.dataset[k] = v;
    x.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    li.append(x);
    return li;
  }

  function paintReview() {
    if (!review) return;
    if (picked.size === 0) {
      review.close();
      return;
    }
    const r = reviewOf(picked, priced, data!.prices, auto, agreed && agreed.cart === cartKey() ? agreed.cents : null);
    const list = $('[data-review-list]', review)!;
    list.replaceChildren(
      ...r.lines.map((line) => {
        const g = games.get(line.game);
        if (line.kind === 'game') {
          return reviewRow(
            g?.clips ?? [],
            `Jogo inteiro · ${teamsLabel(g)}`,
            [plural(line.clips, 'clipe', 'clipes'), g?.round].filter(Boolean).join(' · '),
            money(line.cents),
            `Tirar o jogo ${teamsLabel(g)}`,
            { reviewGame: line.game },
          );
        }
        const c = clips.get(line.clip);
        return reviewRow(
          [line.clip],
          teamsLabel(g),
          c ? `Clipe ${c.n} de ${c.of}${c.seconds ? ` · ${c.seconds} s` : ''}` : 'Clipe',
          null,
          c ? `Tirar o clipe ${c.n} de ${c.of}` : 'Tirar o clipe',
          { reviewClip: line.clip },
        );
      }),
    );

    // A game the cart completed: say why, and let the buyer go back to their own clips.
    const swap = $('[data-review-swap]', review)!;
    const swapped = r.lines.find((l) => l.kind === 'game' && l.auto);
    swap.hidden = !swapped;
    if (swapped && swapped.kind === 'game') {
      const g = games.get(swapped.game);
      const mine = (g?.clips ?? []).filter((c) => chosen.has(c)).length;
      swap.replaceChildren();
      const p = document.createElement('p');
      const strong = document.createElement('strong');
      strong.className = 'text-amber';
      strong.textContent = 'Ficou mais barato. ';
      p.append(strong, `Seus ${plural(mine, 'clipe', 'clipes')} de ${teamsLabel(g)} custariam o mesmo ou mais que o jogo inteiro, então levamos os ${swapped.clips} clipes por ${money(swapped.cents)}.`);
      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'text-amber mt-1 min-h-11 font-bold underline';
      undo.dataset.reviewKeep = swapped.game;
      undo.textContent = 'Prefiro só os meus clipes';
      swap.append(p, undo);
    }

    // One offer: completing a game for at most one clip more.
    const offer = $('[data-review-offer]', review)!;
    const o = gameOffer(picked, priced, data!.prices, keep);
    offer.hidden = !o;
    if (o) {
      $('[data-review-offer-text]', offer)!.textContent = `Leve o jogo inteiro (${teamsLabel(games.get(o.game))}): mais ${plural(o.clips - (games.get(o.game)?.clips.filter((c) => picked.has(c)).length ?? 0), 'clipe', 'clipes')} por + ${money(o.extraCents)}`;
      $<HTMLElement>('[data-review-offer-add]', offer)!.dataset.game = o.game;
    }

    $('[data-review-total]', review)!.textContent = money(r.totalCents);
    $('[data-review-full]', review)!.textContent = r.savingCents > 0 ? money(r.fullCents) : '';
    const files = filesCount();
    $('[data-review-meta]', review)!.textContent = [
      plural(picked.size, 'clipe', 'clipes'),
      plural(files, 'arquivo', 'arquivos'),
      r.savingCents > 0 ? `você economiza ${money(r.savingCents)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    if (!paying) $('[data-review-pay-label]', review)!.textContent = `Pagar ${money(r.totalCents)}`;
  }

  function openReview() {
    if (!review || picked.size === 0) return;
    sayInReview(null);
    paintReview();
    if (!review.open) {
      review.showModal();
      track('review_open', { event: data!.slug });
    }
  }

  review?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === review || target.closest('[data-review-close]')) {
      review.close();
      return;
    }
    const game = target.closest<HTMLElement>('[data-review-game]');
    if (game) {
      toggleGame(game.dataset.reviewGame!);
      return;
    }
    const clip = target.closest<HTMLElement>('[data-review-clip]');
    if (clip) {
      toggleClip(clip.dataset.reviewClip!);
      return;
    }
    const kept = target.closest<HTMLElement>('[data-review-keep]');
    if (kept) {
      keepClipByClip(kept.dataset.reviewKeep!);
      return;
    }
    const add = target.closest<HTMLElement>('[data-review-offer-add]');
    if (add?.dataset.game) {
      toggleGame(add.dataset.game);
      return;
    }
    if (target.closest('[data-review-pay]')) void pay();
  });

  // ---- Paying: the server works the price out again and opens Stripe's form (Pix or card) inside the page. --------
  const buy = $<HTMLButtonElement>('[data-cart-buy]');
  const message = $('[data-cart-message]');
  const payButton = $<HTMLButtonElement>('[data-review-pay]');
  let paying = false;
  const say = (text: string | null) => {
    if (!message) return;
    message.textContent = text ?? '';
    message.classList.toggle('hidden', !text);
  };
  const hooks = {
    eventSlug: data.slug,
    eventName: data.name,
    // Paid: the cart was bought, empty it.
    onPaid() {
      track('order_paid', { event: data.slug });
      clearCart();
      agreed = null;
      say(null);
      render();
    },
    onChange: () => render(),
    // "Gerar um novo Pix" in the waiting panel: back to the drawer, to pay again.
    onPayAgain: () => openReview(),
  };

  async function pay() {
    if (paying || picked.size === 0) return;
    paying = true;
    if (payButton) payButton.disabled = true;
    $('[data-review-busy]')?.classList.remove('hidden');
    $('[data-review-pay-label]')!.textContent = 'Abrindo o pagamento…';
    sayInReview(null);
    say(null);
    track('checkout_open', { event: data!.slug });
    const error = await openCheckout({
      ...hooks,
      eventId: data!.eventId,
      clips: [...picked],
      expectedCents: totalOf(quote(picked, data!.games, data!.prices)),
      onPriceChanged(totalCents) {
        agreed = { cart: cartKey(), cents: totalCents };
        render();
      },
      onUnavailable(ids) {
        for (const id of ids) {
          picked.delete(id);
          chosen.delete(id);
        }
        render();
      },
    });
    paying = false;
    if (payButton) payButton.disabled = false;
    $('[data-review-busy]')?.classList.add('hidden');
    if (error) {
      // Every clip left the sale: the drawer closed with the cart, so say it where it shows.
      if (picked.size === 0) toast(error);
      else sayInReview(error);
    } else {
      review?.close();
    }
    render();
  }

  buy?.addEventListener('click', openReview);
  // An order kept from an earlier visit: the wait goes on, or its clips are a tap away.
  resumeOrder(data.eventId, hooks);

  render();
  void grow();
  // Coming from the events home's athlete search: ?busca=<name> fills the search box.
  // Else the last search that found clips on this device: whoever comes back lands on their own clips.
  let remembered: string | null = null;
  try {
    remembered = localStorage.getItem(searchKey);
  } catch {}
  const wanted = (new URLSearchParams(location.search).get('busca') ?? remembered ?? '').trim().slice(0, 60);
  if (wanted && input) {
    input.value = wanted;
    void search(wanted);
    $('[data-search-form]')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    if (location.search.includes('busca=')) history.replaceState(null, '', location.pathname);
  }
  const asked0 = new URLSearchParams(location.search).get('clipe');
  if (asked0 && clips.has(asked0)) open(asked0);
}

/** "Em breve": days and hours to the first day (00:00 in Brazil), and an .ics file for the visitor's calendar. */
function startCountdown(data: Data) {
  const box = $('[data-countdown]');
  if (box && data.calendar) {
    const start = Date.parse(`${data.calendar.starts}T00:00:00-03:00`);
    const tick = () => {
      const left = Math.max(0, start - Date.now());
      const days = Math.floor(left / 86_400_000);
      const hours = Math.floor((left % 86_400_000) / 3_600_000);
      $('[data-count-days]', box)!.textContent = String(days);
      $('[data-count-hours]', box)!.textContent = String(hours).padStart(2, '0');
    };
    tick();
    setInterval(tick, 60_000);
  }
  $('[data-calendar]')?.addEventListener('click', () => {
    if (!data.calendar) return;
    const d = (iso: string) => iso.replaceAll('-', '');
    const end = new Date(`${data.calendar.ends}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
    const url = `${location.origin}/eventos/${data.slug}`;
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Reprize//Eventos//PT',
      'BEGIN:VEVENT',
      `UID:${data.eventId}@reprizeapp.com`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`,
      `DTSTART;VALUE=DATE:${d(data.calendar.starts)}`,
      `DTEND;VALUE=DATE:${d(end.toISOString().slice(0, 10))}`,
      `SUMMARY:${esc(data.name)}`,
      data.calendar.place ? `LOCATION:${esc(data.calendar.place)}` : '',
      `DESCRIPTION:${esc(`Os clipes saem durante o evento: ${url}`)}`,
      `URL:${url}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ]
      .filter(Boolean)
      .join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    a.download = `${data.slug}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Evento salvo. Abra o arquivo para pôr na agenda');
  });
}
