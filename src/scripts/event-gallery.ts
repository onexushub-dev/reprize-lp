/**
 * The event page's behavior (src/components/event-page.astro): the clips grid, which grows a page at a time as the
 * visitor scrolls (pictures and previews come from /api/events/clips); picking clips and whole games; the cart bar with
 * the event's discounts; the search by athlete (names never shown) and the filter by round; the clip player (window on
 * wide screens, full screen with swipe on phones, ?clipe=<id> in the address so a clip can be shared) with the switch
 * between Modo Foco: Bola and the original; a shield that blurs the pictures when a screenshot may be on its way; and,
 * before the event starts, the countdown with "Pôr na agenda".
 */
import { money, quote, type Prices, type PricedGame, type Tier } from '../data/pricing';
import { openCheckout, resumeOrder } from './event-checkout';

type Clip = { id: string; game: string; n: number; of: number; seconds: number | null };
type Media = { id: string; cover: string | null; preview: string | null; previewOriginal: string | null };
/** originalOnly: the game is offered as the original file only (no Modo Foco: Bola), chosen in the Studio. */
type Game = PricedGame & { name: string; round: string | null; court: string | null; teams: string[]; originalOnly?: boolean };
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

  // Picks: kept for the visit (sessionStorage), per event; clips the team removed meanwhile are dropped.
  const storeKey = `reprize-cart-${data.eventId}`;
  const picked = new Set<string>();
  try {
    for (const id of JSON.parse(sessionStorage.getItem(storeKey) ?? '[]')) if (clips.has(id)) picked.add(id);
  } catch {}

  const cart = $('[data-cart]');
  let current: Clip | null = null;
  // The server's total for this exact cart, after it answered `price_changed`: shown and sent until the cart changes.
  let agreed: { cart: string; cents: number } | null = null;
  const cartKey = () => [...picked].sort().join(',');
  const totalOf = (q: ReturnType<typeof quote>) => (agreed && agreed.cart === cartKey() ? agreed.cents : q.totalCents);

  function render() {
    $$('[data-pick]').forEach((b) => paintPick(b));
    for (const g of data!.games) {
      const allIn = g.clips.every((c) => picked.has(c));
      $(`[data-whole="${g.id}"]`)?.setAttribute('aria-pressed', String(allIn));
    }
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
      $('[data-cart-count]', cart)!.textContent = `${parts.join(' + ')} · ${picked.size * 2} arquivos`;
      const total = totalOf(q);
      $('[data-cart-total]', cart)!.textContent = money(total);
      $('[data-cart-full]', cart)!.textContent = q.fullCents > total ? money(q.fullCents) : '';
      $('[data-cart-off]', cart)!.textContent = q.tier ? ` · ${q.tier.pct}% off` : '';
      $('[data-cart-nudge]', cart)!.textContent = nudge(q.looseClips.length, data!.prices.tiers, q.tier);
    }
    if (current) paintViewerCart(current, q);
    try {
      sessionStorage.setItem(storeKey, JSON.stringify([...picked]));
    } catch {}
  }

  function paintPick(b: HTMLElement) {
    const on = picked.has(b.dataset.pick!);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Tirar do carrinho' : 'Pôr no carrinho');
    $('[data-plus]', b)?.toggleAttribute('hidden', on);
    $('[data-cart-icon]', b)?.toggleAttribute('hidden', on);
    $('[data-check]', b)?.toggleAttribute('hidden', !on);
    b.closest('[data-clip]')?.classList.toggle('is-picked', on);
  }

  function toggleClip(id: string): boolean {
    const on = !picked.has(id);
    if (on) picked.add(id);
    else picked.delete(id);
    render();
    return on;
  }

  function toggleGame(id: string): boolean {
    const game = games.get(id);
    if (!game) return false;
    const allIn = game.clips.every((c) => picked.has(c));
    for (const c of game.clips) if (allIn) picked.delete(c);
    else picked.add(c);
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
    }</div><ul class="clip-grid mt-4" data-game-list></ul>`;
    grid!.append(article);
    fitTeamNames(article);
    return article;
  }

  // Phones (under 768 px): both names of a game on one line at one shared size, the largest that fits down to 15 px;
  // past that they wrap between words. Wide screens keep the stylesheet's sizes.
  const phone = matchMedia('(max-width: 767px)');
  function fitTeamNames(root: ParentNode) {
    for (const match of $$('.board-match', root)) {
      const names = $$('.board-name', match);
      match.classList.remove('is-wrapped');
      names.forEach((n) => (n.style.fontSize = ''));
      if (!phone.matches || !names.length) continue;
      const tooWide = () => names.some((n) => n.scrollWidth > n.clientWidth + 0.5);
      let size = parseFloat(getComputedStyle(names[0]!).fontSize);
      while (size > 15 && tooWide()) {
        size -= 1;
        names.forEach((n) => (n.style.fontSize = `${size}px`));
      }
      if (tooWide()) match.classList.add('is-wrapped');
    }
  }
  // Refit when the width changes (rotation, resize, the fonts arriving); a taller grid (more clips) changes nothing.
  let fitting = 0;
  let fittedWidth = 0;
  const refit = () => {
    cancelAnimationFrame(fitting);
    fitting = requestAnimationFrame(() => {
      if (grid) fitTeamNames(grid);
    });
  };
  if (grid) {
    new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width !== fittedWidth) {
        fittedWidth = entry.contentRect.width;
        refit();
      }
    }).observe(grid);
  }
  void document.fonts?.ready.then(refit);
  document.fonts?.addEventListener('loadingdone', refit);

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
${c.seconds ? `<span class="clip-dur absolute bottom-1.5 left-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-bold text-white">${c.seconds} s</span>` : ''}
<span class="absolute top-1/2 left-1/2 flex size-10 -translate-x-1/2 -translate-y-1/2 scale-90 items-center justify-center rounded-full bg-black/55 opacity-0 backdrop-blur-sm transition-[opacity,transform] duration-200 group-hover:scale-100 group-hover:opacity-100" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="white"><path d="M8 5v14l11-7z"/></svg></span>
</button>${
      data!.selling
        ? `<button type="button" class="pick absolute top-1.5 right-1.5 flex size-8 items-center justify-center rounded-full border-2 border-white bg-black/55 text-white backdrop-blur-sm active:scale-90" aria-pressed="false" data-pick="${c.id}"><span class="pick-face"><svg class="pick-mark" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" data-plus/><path d="M5 12.5l4.5 4.5L19 7.5" data-check hidden/></svg><svg class="pick-cart" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-cart-icon><path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/><circle cx="9.5" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/></svg></span></button>`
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
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asked = 0;

  function applyFilters() {
    order = all.filter((id) => (!hits || hits.has(id)) && (!round || games.get(clips.get(id)!.game)?.round === round));
    nothing?.classList.toggle('hidden', !hits || order.length > 0);
    restart();
    return order.length;
  }

  async function search(text: string) {
    const ask = ++asked;
    if (text.length < 2) {
      busy?.classList.add('hidden');
      if (note) note.textContent = initialNote;
      if (hits) {
        hits = null;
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
      const count = applyFilters();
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
    void search('');
    input?.focus();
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
  const onlyOriginal = (clip: Clip | null) => !!clip && !!games.get(clip.game)?.originalOnly;
  const sourceOf = (m: Media | undefined, which: Mode) =>
    (which === 'focus' ? (onlyOriginal(current) ? null : m?.preview) : m?.previewOriginal) ?? null;

  function paintViewerCart(clip: Clip, q = quote(picked, data!.games, data!.prices)) {
    const add = $('[data-v-add]');
    const on = picked.has(clip.id);
    if (add) {
      add.setAttribute('aria-pressed', String(on));
      $('[data-add-label]', add)!.textContent = on ? 'No carrinho' : 'Adicionar ao carrinho';
      const only = onlyOriginal(clip);
      $('[data-add-sub]', add)!.textContent = on
        ? only ? 'Arquivo original' : 'Original + Modo Foco: Bola'
        : `${money(data!.prices.clipCents)} · ${only ? 'arquivo original' : 'original + Modo Foco'}`;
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
      const text = picked.size ? nudge(q.looseClips.length, data!.prices.tiers, q.tier) : '';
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
    const only = onlyOriginal(clip);
    if (only) mode = 'original';
    viewer?.toggleAttribute('data-only-original', only);
    const files = $('[data-v-files]');
    if (files) files.textContent = only ? 'este clipe · arquivo original' : 'este clipe · 2 arquivos';
    const receive = $('[data-v-receive-title]');
    if (receive) receive.textContent = only ? 'O que você recebe: o arquivo original do clipe' : 'O que você recebe: 2 arquivos por clipe';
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
    toggleClip(current.id);
    add.classList.remove('pop');
    void add.offsetWidth;
    add.classList.add('pop');
    toast(`Adicionado · ${plural(picked.size, 'clipe', 'clipes')} no carrinho`, true);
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
      picked.clear();
      render();
      toast('Carrinho limpo');
    }
    if (menu && !menu.classList.contains('hidden') && !target.closest('[data-v-menu]') && !target.closest('[data-v-more]')) {
      menu.classList.add('hidden');
    }
  });

  // ---- Buying: the server works the price out again and opens the payment (Pix or card) inside the page. -----------
  const buy = $<HTMLButtonElement>('[data-cart-buy]');
  const message = $('[data-cart-message]');
  const buyLabel = 'Ir para o carrinho';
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
      picked.clear();
      agreed = null;
      say(null);
      render();
    },
    onChange: () => render(),
  };
  buy?.addEventListener('click', async () => {
    buy.disabled = true;
    $('[data-buy-busy]')?.classList.remove('hidden');
    $('[data-buy-arrow]')?.classList.add('hidden');
    $('[data-buy-label]')!.textContent = 'Abrindo…';
    say(null);
    const error = await openCheckout({
      ...hooks,
      eventId: data.eventId,
      clips: [...picked],
      expectedCents: totalOf(quote(picked, data.games, data.prices)),
      onPriceChanged(totalCents) {
        agreed = { cart: cartKey(), cents: totalCents };
        render();
      },
      onUnavailable(ids) {
        for (const id of ids) picked.delete(id);
        render();
      },
    });
    say(error);
    // Every clip left the sale: the cart bar slid away with its message, so say it where it shows.
    if (error && picked.size === 0) toast(error);
    buy.disabled = false;
    $('[data-buy-busy]')?.classList.add('hidden');
    $('[data-buy-arrow]')?.classList.remove('hidden');
    $('[data-buy-label]')!.textContent = buyLabel;
  });
  // An order kept from an earlier visit: the wait goes on, or its clips are a tap away.
  resumeOrder(data.eventId, hooks);

  render();
  void grow();
  // Coming from the events home's athlete search: ?busca=<name> fills the search box.
  const wanted = new URLSearchParams(location.search).get('busca')?.trim().slice(0, 60);
  if (wanted && input) {
    input.value = wanted;
    void search(wanted);
    // On phones the form sits in the bar pinned under the header: scroll to the heading above it instead.
    const target = matchMedia('(max-width: 767px)').matches ? $('[data-find-title]') : $('[data-search-form]');
    target?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(null, '', location.pathname);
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
