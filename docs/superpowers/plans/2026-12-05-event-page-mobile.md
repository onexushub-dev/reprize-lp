# Event pages on phones Implementation Plan 

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the event pages on phones (scoreboard names, first screen, touch targets, filters, header) and make buying a whole game a single tap to the payment.

**Architecture:** The scoreboard's numbers and HTML move into a pure module (`src/scripts/game-board.ts`) that `event-gallery.ts` renders and wires; `event-page.astro` gets the new hero, price line and sticky search block; the header decides "shop mode" from the URL with a pure helper. Visual rules live in the existing global `<style>` of `event-page.astro`.

**Tech Stack:** Astro 7, Tailwind v4, TypeScript, `node --test` (TS run directly, imports with `.ts` extension), puppeteer-core with the system Chrome for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-05-event-page-mobile-design.md` (read it first; the before/after artifact it links is the visual reference).

Worktree: `/Users/marcus/Documents/reprize-lp-event-mobile`, branch `feat/event-page-mobile` (from `origin/main` at e42e84e, which already moved the organizer into the hero with a logo).

## Global Constraints

- Code, names, comments and commits in English; visitor copy in Portuguese exactly as the spec writes it.
- Touch targets ≥ 44 px (pick button area 48 px). Inputs 16 px. No sideways page scroll at 320-1440 px.
- Team names: one line each, never cut, never wrapped; both names of a game share one size; floor 15 px.
- Scoreboard phase line never repeats the team names.
- Struck "loose" price = the game's clips priced loose by `quote()` (quantity tiers applied). Never invented.
- "Comprar jogo" adds the whole game and opens the payment in the same tap.
- Event-page container `max-w-6xl` (the header's).
- `prefers-reduced-motion` respected for any new motion. No new dependencies in `package.json`.
- Tests: `npx -y pnpm@12.15.0 test`; build: `npx -y pnpm@12.15.0 build`; dev server: `npx -y pnpm@12.15.0 astro dev --background` (port 4321; `astro dev stop` after).

## Review Focus

1. A game whose whole-game price is not cheaper than its loose clips (e.g. 4 clips × R$ 4,99 = 19,96 vs 19,90 with tiers, or a game priced above): expect no misleading strike or badge (offer hidden when loose ≤ game price) — pinned in Task 1.
2. A game with 0 or 1 team, or teams with empty strings: expect the solo layout with the game's name, no "vs" — pinned in Task 1.
3. Team names with HTML characters (`<`, `&`, quotes): expect escaped text — pinned in Task 1.
4. "Comprar jogo" while the payment is already opening (double tap) or after the event stops selling: expect one checkout, no strip when not selling — pinned in Task 2.
5. Very narrow phones (320 px) and long pairs ("Instituto Seven" vs "Noroeste Bulls"): expect both names on one line at ≥ 15 px and no page overflow — pinned in Task 7's browser check.

---

### Task 1: Scoreboard model and HTML (pure)

**Files:**
- Create: `src/scripts/game-board.ts`
- Test: `src/scripts/game-board.test.ts`

**Interfaces:**
- Consumes: `quote`, `money`, `type Prices`, `type PricedGame` from `../data/pricing.ts`.
- Produces:
  - `type BoardGame = PricedGame & { name: string; round: string | null; court: string | null; teams: string[] }`
  - `type GameOffer = { gameCents: number; looseCents: number; pct: number; clipCount: number }`
  - `gameOffer(game: BoardGame, prices: Prices): GameOffer | null` — `gameCents = game.gameCents ?? prices.gameCents`; `looseCents = quote(game.clips, [], prices).totalCents`; `pct = Math.round((1 - gameCents / looseCents) * 100)`; `null` when no game price, no clips, or `looseCents <= gameCents`.
  - `phaseLine(game: BoardGame, offer: GameOffer | null): string` — `[round, court as "Quadra X" (reuse the courtOf rule: a bare "A" reads "Quadra A"), offer ? null : "N clipes"/"1 clipe"]` joined by `" · "`.
  - `boardHtml(game: BoardGame, offer: GameOffer | null, clipCents: number): string` — the whole `.board` markup below; every value escaped.
  - `initials(team: string): string` and `courtOf(game)` moved here from `event-gallery.ts` (exported; gallery imports them).

Markup contract (class names are what Task 2's CSS styles; data attributes are what Task 2 wires):
```html
<div class="board">
  <!-- only when offer -->
  <div class="board-offer">
    <span class="offer-text"><small>Jogo inteiro · 13 clipes</small>
      <span><b>R$ 19,90</b><s>R$ 64,87</s><span class="offer-off">-69%</span></span></span>
    <button type="button" class="offer-buy" data-whole="GAME_ID" aria-pressed="false">Comprar jogo</button>
    <p class="offer-each">Ou escolha individualmente: <b>R$ 4,99 por clipe</b></p>
  </div>
  <div class="board-match">
    <span class="board-phase">Fase de grupos</span>
    <!-- 2 teams --><h2 class="board-teams" aria-label="AEGB contra Resenhudos, Fase de grupos">
      <span class="board-team"><span class="board-badge" aria-hidden="true">AE</span><span class="board-name">AEGB</span></span>
      <span class="board-vs" aria-hidden="true">vs</span>
      <span class="board-team"><span class="board-badge" aria-hidden="true">RE</span><span class="board-name">Resenhudos</span></span></h2>
    <!-- otherwise --><h2 class="board-title">Torneio de 3 pontos</h2>
  </div>
</div>
```
The badge `-N%` only when `pct >= 10`; `<s>` only when `looseCents > gameCents` (always true when offer exists); `.board-phase` omitted when `phaseLine` is empty.

- [ ] **Step 1: Write the failing tests** in `src/scripts/game-board.test.ts`:

```ts
// money() writes a no-break space after R$ (U+00A0): the regexes below use \s for it.
const prices = { clipCents: 499, gameCents: 1990, tiers: [] };
const game = (n: number, extra = {}) => ({ id: 'g1', name: 'AEGB x Resenhudos', round: 'Fase de grupos', court: null,
  teams: ['AEGB', 'Resenhudos'], clips: Array.from({ length: n }, (_, i) => `c${i}`), gameCents: null, ...extra });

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
  assert.match(html, />AEGB</); assert.match(html, />Resenhudos</);
  assert.doesNotMatch(html.match(/<span class="board-phase">[^<]*/)![0], /AEGB/);
  assert.match(html, /data-whole="g1"/); assert.match(html, />Comprar jogo</);
  assert.match(html, /R\$\s19,90/); assert.match(html, /<s>R\$\s64,87<\/s>/); assert.match(html, />-69%</);
  assert.match(html, /Ou escolha individualmente: <b>R\$\s4,99 por clipe<\/b>/);
});
test('board: no strip without an offer; solo layout without two teams', () => {
  const solo = boardHtml(game(25, { name: 'Torneio de 3 pontos', round: null, teams: ['', 'X'] }), null, 499);
  assert.doesNotMatch(solo, /board-offer|board-vs/);
  assert.match(solo, /<h2 class="board-title">Torneio de 3 pontos<\/h2>/);
});
test('board: escapes names', () => {
  const html = boardHtml(game(2, { teams: ['A<b>&', 'B"'] }), null, 499);
  assert.match(html, /A&lt;b&gt;&amp;/); assert.doesNotMatch(html, /A<b>/);
});
test('board: no badge under 10 % off', () => {
  assert.doesNotMatch(boardHtml(game(5), gameOffer(game(5), { ...prices, gameCents: 2400 }), 499), /offer-off/); // 2495 vs 2400 = 4 %
});
```

- [ ] **Step 2: Run and see them fail**
Run: `node --test src/scripts/game-board.test.ts` — Expected: FAIL, module not found.

- [ ] **Step 3: Implement `src/scripts/game-board.ts`** per the Interfaces block. Teams used for the versus: `teams.map(trim).filter(Boolean)`; exactly 2 → versus, else solo with `game.name`. `aria-label` of the versus: `"<A> contra <B>, <phaseLine>"` (or without the phase part when empty). Use `money()` for every price.

- [ ] **Step 4: Run tests** — `npx -y pnpm@12.15.0 test` — Expected: all pass (old and new).

- [ ] **Step 5: Commit** — `git add src/scripts/game-board.ts src/scripts/game-board.test.ts && git commit -m "feat(event-page): scoreboard model with the whole-game offer"`

---

### Task 2: Scoreboard on the page, name fitting, "Comprar jogo" opens the payment

**Files:**
- Modify: `src/scripts/event-gallery.ts` (`gameArticle`, `render`, the document click handler, the `buy` click handler; remove the local `initials`/`courtOf`/`teamsOf` now in game-board if unused)
- Modify: `src/components/event-page.astro` (global `<style>`: replace every `.board*` and `.game-whole` rule with the new ones)

**Interfaces:**
- Consumes: `gameOffer`, `boardHtml`, `initials`, `courtOf` from `./game-board.ts` (gallery imports without extension like its other imports if the bundler needs it; keep the style the file already uses).
- Produces: `fitTeamNames(root: ParentNode): void` (in `event-gallery.ts`, not exported) — for each `.board-teams`: clear inline font sizes, read the computed size, then while any `.board-name` has `scrollWidth > clientWidth` and size > 15, decrease both names by 1 px.

Behavior to implement:
- `gameArticle(g)` sets `article.innerHTML = boardHtml(g, data.selling ? gameOffer(g, data.prices) : null, data.prices.clipCents) + '<ul class="clip-grid mt-3" data-game-list></ul>'`, then calls `fitTeamNames(article)`.
- One `ResizeObserver` on `[data-grid]` and `document.fonts.ready` both call `fitTeamNames(grid)` (rAF-throttled).
- `render()`: for each game's `[data-whole]`, `aria-pressed` = all clips picked, text `"No carrinho ✓"` when pressed else `"Comprar jogo"`.
- Document click on `[data-whole]` (the strip's button; the viewer's `[data-v-whole]` keeps its own toggle): if not every clip is picked, add them all (no toggling off), `render()`, then trigger the payment exactly as the cart bar does (`buy.click()`); if `buy.disabled` (already opening), only add. When the game was already in the cart, just open the payment.
- CSS (values from the spec): `.board` card with `overflow:hidden`; `.board-offer` grid `minmax(0,1fr) auto`, amber-tinted background `color-mix(in srgb, var(--color-amber) 13%, transparent)` and bottom border at 35 %; `.offer-buy` amber, `min-height:44px`, pill; pressed state outlined amber; `.offer-each` spans both columns, left on phones, right from 768 px; `.board-match` padding 12/14 px, `.board-phase` centred amber 11 px tracking 0.12em; `.board-teams` grid `minmax(0,1fr) auto minmax(0,1fr)`; `.board-team` column centred on phones, row from 768 px with the first team `row-reverse` and pushed to the inner side; `.board-name` `display:block; white-space:nowrap; overflow:hidden; max-width:100%`, 24 px phone / 36 px from 768 px, display font uppercase; `.board-vs` muted 20/26 px.

- [ ] **Step 1:** Implement the above. Keep `paintViewerCart`'s whole-game button untouched.
- [ ] **Step 2:** `npx -y pnpm@12.15.0 test` and `npx -y pnpm@12.15.0 build` — Expected: pass, no type errors.
- [ ] **Step 3: Browser check** — dev server, open `/eventos/copa-sesi-3x3` (production data via the dev API) at 402 × 874 with the checker from Task 7 (`node <scratch>/check-event.mjs http://localhost:4321/eventos/copa-sesi-3x3 402 874`): expect `scrollWidth == 402`, no `.board-name` with `scrollWidth > clientWidth`, `.offer-buy` height ≥ 44. Tap "Comprar jogo" once: the cart has the 13 clips and the payment dialog opens (`[data-checkout][open]`).
- [ ] **Step 4: Commit** — `git commit -am "feat(event-page): versus scoreboard with the whole-game offer; Comprar jogo opens the payment"`

---

### Task 3: Clip thumbnail buttons

**Files:**
- Modify: `src/scripts/event-gallery.ts` (`card()`, `paintPick()`)
- Modify: `src/components/event-page.astro` (style `.pick` rules)

- [ ] **Step 1:** In `card()`: duration chip → `class="clip-dur"` (absolute, `left:6px; bottom:6px; height:30px`, grid centre, 12 px bold, `background: rgba(10,10,10,.72)`, `border:1px solid rgba(255,255,255,.18)`, radius 8 px, padding `0 8px`). Pick button → `class="pick"` positioned `right:0; bottom:0; width:48px; height:48px; display:flex; align-items:flex-end; justify-content:flex-end; padding:0 6px 6px 0` containing `<span class="pick-face">` 30 × 30, radius 8, same dark style, with two SVGs: cart (`data-cart-icon`) and check (`data-check`, hidden). Cart path: `M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2` plus circles at (9.5,20) and (17,20) r 1.3, stroke 2.
- [ ] **Step 2:** `paintPick()`: toggle `[data-cart-icon]`/`[data-check]` instead of `[data-plus]`. Picked: `.pick-face` amber background and border, ink colour; the card keeps its amber ring. Hover keeps colour change only (no scale on the face that shifts layout); the existing tap pop animation stays on the face and respects reduced motion.
- [ ] **Step 3:** test + build; browser: `.pick` box 48 × 48, `.pick-face` and `.clip-dur` bottoms equal (± 1 px).
- [ ] **Step 4: Commit** — `git commit -am "feat(event-page): cart button and duration chip on clip thumbnails"`

---

### Task 4: Event page first screen (hero, price line, sticky search)

**Files:**
- Modify: `src/components/event-page.astro` (markup of the hero, the gallery branch's sections, styles)
- Modify: `src/scripts/event-gallery.ts` only if a selector it uses moves (`[data-search-form]`, `[data-search]`, `[data-search-note]`, `[data-rounds]`, `[data-share-event]` keep their names)

Changes (spec § Event page):
- [ ] **Step 1: Containers** — every `max-w-7xl` in the file → `max-w-6xl`.
- [ ] **Step 2: Breadcrumb** — `nav` gets `hidden sm:flex`.
- [ ] **Step 3: Hero** — one card (`border-line bg-surface rounded-3xl border overflow-hidden`): an art box `relative aspect-[3/1] bg-black` holding the cover `<img>` (object-cover, `fetchpriority="high"`) or `SportCover`, and the chips (Em breve / Ao vivo / sport) absolute at top-left (10 px), chip style dark translucent with the live one red. No gradient over the art. Body (`p-4 sm:p-6`, grid; from `sm` two columns `minmax(0,1fr) auto`): `h1` `text-3xl sm:text-5xl` (no longer white-on-image: use `text-paper`); meta line 1: calendar icon + `[when, "N clipes em M jogos"]` joined " · "; meta line 2: pin icon + venue; organizer row (the one e42e84e added: logo/initials, name, links) recoloured for the surface (`text-paper`, links `text-muted hover:text-amber`) with a top border on phones; the share button becomes a 44 px round icon button (`aria-label="Compartilhar"`, keep `data-share-event`) at the end of the organizer row on phones and at the top of the right column from `sm`. The `soon` branch uses the same hero.
- [ ] **Step 4: Price line** — replace the `showDeals` section with `<p>` right under the hero (`mt-4`): `<b>{money(clipCents)} por clipe</b>` + (gamePrice ? " ou desconto em um jogo inteiro" : "") + tiers text (`· {pct}% off a partir de {min} clipes`, for each tier) + a second line in muted "Original + Modo Foco em cada clipe." Show it when `gallery.selling`.
- [ ] **Step 5: Search block** — keep `<h2>Ache seus clipes</h2>` (`text-2xl sm:text-3xl`, `mt-6`), drop the surface card around it. Wrap the search form and the round chips in `<div class="find-bar sticky top-[65px] z-30 sm:top-[77px]">` with the page background at 95 % and backdrop blur, bottom border, `py-2`. Search field full width, rounded-full, `min-h-12`, placeholder unchanged; remove the "Buscar" button (the input searches as you type; Enter submits). Round chips: `.round-chip` `min-height:44px`; the chip row keeps `overflow-x:auto` and gets a right-edge fade (`mask-image: linear-gradient(90deg, #000 calc(100% - 32px), transparent)`). The result note `[data-search-note]` sits under the sticky block; drop its static "N clipes em M jogos" text (start empty) and the right-hand helper sentence.
- [ ] **Step 6:** Remove the now-unused `tiers`/`showDeals` markup bits and any style left without markup.
- [ ] **Step 7:** test + build; browser at 402 × 874: page width 402; first `.clip-card` top < 874; the find bar stays at y = 65 after scrolling 1500 px; at 1440: hero body columns, header and content left edges equal (± 1 px).
- [ ] **Step 8: Commit** — `git commit -am "feat(event-page): clean hero, one price line, sticky search on phones"`

---

### Task 5: Header in shop pages

**Files:**
- Create: `src/data/shop-path.ts`
- Test: `src/data/shop-path.test.ts`
- Modify: `src/components/header.astro`

**Interfaces:**
- Produces: `isShopPath(pathname: string): boolean` — true for `/eventos`, `/eventos/…`, `/orders/…`, `/my-clips`, with or without a trailing slash and with an optional `/en` prefix; false for `/`, `/download`, `/eventosx`, `/privacy`.

- [ ] **Step 1: Failing test** — `assert.equal(isShopPath(p), want)` for each of: `['/eventos', true]`, `['/eventos/', true]`, `['/eventos/copa-sesi-3x3', true]`, `['/orders/ABC', true]`, `['/my-clips', true]`, `['/en/my-clips', true]`, `['/', false]`, `['/download', false]`, `['/eventosx', false]`, `['/privacy', false]`.
- [ ] **Step 2:** Run, see it fail; implement with one regex; run, see it pass.
- [ ] **Step 3: Header** — `const shop = isShopPath(Astro.url.pathname)`. When `shop`: the "Meus clipes" label is visible on phones (`<span>` without `sr-only`; link `min-h-11 px-4` instead of `size-11`), and the download link gets `hidden sm:inline-flex`. The phone menu (`#mobile-menu`) gets, when `shop`, a first item: a link "Baixar o app" with the download icon, same `href`/`data-download-link`/store data attributes as the header button. Check the 320-389 px rule still fits: logo + "Meus clipes" + menu with no sideways scroll.
- [ ] **Step 4:** test + build; browser at 402 and 320 on `/eventos/copa-sesi-3x3` and on `/`: shop page shows "Meus clipes" text and no "Baixar" in the bar; `/` unchanged.
- [ ] **Step 5: Commit** — `git add src/data/shop-path.ts src/data/shop-path.test.ts && git commit -am "feat(header): label Meus clipes and move Baixar to the menu on shop pages"`

---

### Task 6: Events listing

**Files:**
- Modify: `src/pages/eventos/index.astro`

- [ ] **Step 1:** Remove the eyebrow `<p>` above the `h1`.
- [ ] **Step 2:** Placeholder → `Evento, cidade ou seu nome`.
- [ ] **Step 3:** Filters row: drop `-mx-4 overflow-x-auto px-4 pb-1` for `flex flex-wrap gap-2`; remove the three `<span class="text-muted">Data:</span>`-style prefixes; default options read `Data`, `Estado`, `Esporte` (the `dates` list's "any" entry label and the two `Todos` options); `.filter` gets `min-height:44px`. Keep each `select`'s `aria-label`.
- [ ] **Step 4:** build; browser at 402: all three filters fully inside the viewport, each ≥ 44 px tall; page width 402; at 320 they may wrap to two lines.
- [ ] **Step 5: Commit** — `git commit -am "feat(events): filters in view on phones, shorter search hint"`

---

### Task 7: Browser verification and final pass

**Files:**
- Create (scratch, not committed): `/private/tmp/claude-502/s/961596163658/scratchpad/audit/tool/check-event.mjs` (puppeteer-core already installed there; Chrome at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`; iPhone UA, `isMobile` when width < 768).

The checker prints JSON for a URL and viewport: `{ vw, sw, firstClipTop, cutNames: [...], smallTargets: [...], findBarTop }` where `cutNames` lists `.board-name` with `scrollWidth > clientWidth + 0.5` and their font size, `smallTargets` lists visible `a, button, select, input` under 44 px in either side excluding inline text links in paragraphs and the skip link, `findBarTop` is `.find-bar` top after `scrollTo(0, 1500)`.

- [ ] **Step 1:** Write the checker; run it against the dev server for `/eventos/copa-sesi-3x3` at 402 × 874, 320 × 700, 1440 × 900 and for `/eventos` at 402 × 874. Expected: `sw == vw` everywhere; `cutNames` empty; every font in fitted names ≥ 15 px; `smallTargets` empty or only items outside this work (list them in the final report); on 402: `firstClipTop < 874`, `findBarTop == 65`.
- [ ] **Step 2:** Screenshots at 402 and 1440 into the scratch folder; compare with the artifact's "Depois" columns; fix any mismatch in the owning task's files and commit with a `fix(event-page): …` message.
- [ ] **Step 3:** `npx -y pnpm@12.15.0 test && npx -y pnpm@12.15.0 build` — Expected: all pass.
- [ ] **Step 4:** Stop the dev server (`npx -y pnpm@12.15.0 astro dev stop`).
