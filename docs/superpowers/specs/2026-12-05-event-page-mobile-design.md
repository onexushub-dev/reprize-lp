# Event pages on phones: scoreboard, first screen, fast checkout

Date: 2026-12-05. Status: approved by the owner through the before/after artifact
(https://claude.ai/artifact/PX8SvNR1m21imdQKzgKAZk, 11 rounds of feedback).
Repository: site `reprize-lp`. Pages: `/eventos` (listing) and `/eventos/<slug>` (event page).

## Problem (audit of production on an iPhone 16 Pro, 402 × 874)

1. Team names on each game's scoreboard spill out of the card ("Resenhudos" spans 311-415 px in a card ending at 386).
   The page becomes 415 px wide and slides sideways. Cause: the middle column holds the label
   "FASE DE GRUPOS · AEGB X RESENHUDOS" (tracked capitals) and squeezes the team columns.
2. The first clip is ~1,450 px down: hero with text over the art, organizer card, search card, duplicated
   "328 clipes em 20 jogos", tall discount cards.
3. Touch targets under 44 px: the clip's pick button (32), round chips (39), listing filters (21).
4. The whole-game purchase exists only inside the clip viewer.
5. Listing: two of three filters are off screen; the eyebrow line wraps with "REPRIZE" alone.
6. Phone header: "Meus clipes" is an unlabeled folder icon.
7. Desktop: the event page uses a wider container (max-w-7xl) than the header and listing (max-w-6xl).

Priority from the owner: the best experience for a fast purchase with few taps.

## Decisions

### Game scoreboard (both widths)
- **Offer strip on top** (only when the event sells and the game has a whole-game price cheaper than its clips bought
  loose): small "Jogo inteiro · 13 clipes"; "R$ 19,90" large; the loose price struck through ("R$ 64,87"); an amber
  "-69%" badge when the saving is at least 10 %; an amber button **"Comprar jogo"** (min 44 px) on the right; below,
  "Ou escolha individualmente: **R$ 4,99 por clipe**" (left-aligned on phones, right-aligned under the button on wide).
  - The struck price is what those clips cost loose with the event's quantity discount applied (never inflated).
  - After the game is in the cart the button reads **"No carrinho ✓"**.
- **Match below the strip**: the phase alone on its own line (round, then court; never the team names), then the two
  teams face to face, centred: `Team A  VS  Team B`. On phones each team is its badge above its name; on wide screens
  badge beside name, inner side. **Names never wrap and never cut**: each on one line; both names of a game share one
  font size, the largest that fits (phone 24 px, wide 36 px), down to 15 px.
- A game without two teams (e.g. "Torneio de 3 pontos"): the same strip, then the phase and the game's name centred.
- Without the offer strip, the clip count goes on the phase line.

### Clip thumbnails
- The pick button becomes a **cart icon** in a 30 px rounded square (radius 8, dark, thin border) at the
  **bottom-right**, 6 px from the edges; its touch area is 48 px. Picked: amber square with a check.
- The duration chip matches it: 30 px tall, same style, bottom-left, 6 px from the edges.

### Event page (phone first)
- Breadcrumb hidden on phones (shown from 640 px).
- **Hero**: the cover art clean, 3:1, with the "Ao vivo"/"Em breve" and sport chips over its top-left; below it, on the
  surface: title; "Sáb, 5 dez 2026 · 328 clipes em 20 jogos"; venue; the organizer row (logo or initials, name, links
  such as @handle) with the share button as a 44 px icon at its right. Wide screens: organizer and share in a right
  column of the hero body.
- **Price line** replaces the "Descontos deste evento" cards: "**R$ 4,99 por clipe** ou desconto em um jogo inteiro"
  (the second part only when a whole-game price exists), then "Original + Modo Foco em cada clipe." Quantity tiers, if
  any, follow as "· 10% off a partir de 5 clipes".
- **"Ache seus clipes"** stays as the heading of the search. The search field (placeholder "Seu nome, seu time ou o @")
  and the round chips form a block that **sticks under the site header** while scrolling. No "Buscar" button: the
  search already runs as you type; Enter still submits. Round chips are 44 px tall with a fade at the right edge.
- "328 clipes em 20 jogos" appears once (hero). The result note of a search stays below the sticky block.
- Container: max-w-6xl, the header's width, everywhere on the page.

### Fast checkout
- **"Comprar jogo"** puts every clip of that game in the cart and **opens the payment at once** (one tap from the
  scoreboard to Pix/card). When the game is already in the cart ("No carrinho ✓") the tap opens the payment.
  Removing stays possible through each clip's cart button and the cart bar's clear button.
- The cart bar's button keeps opening the payment directly.

### Listing (`/eventos`)
- No eyebrow line above "Encontre seus clipes".
- Placeholder "Evento, cidade ou seu nome" (fits at 402 px; keeps the athlete search discoverable).
- The three filters wrap (no sideways scroll), each at least 44 px tall; their default options read "Data", "Estado",
  "Esporte" (no "Data:" prefix), so all three fit on one line on a phone.

### Header
- On `/eventos…`, `/orders/…` and `/my-clips`: on phones "Meus clipes" shows its label and the "Baixar" button moves
  into the ☰ menu ("Baixar o app"). Other pages and all wide screens stay as today.

## Out of scope
The clip viewer, the checkout dialog, the order and my-clips pages' content, English copy for event pages, fixing the
event's data ("Goiânia Heats", "instituto Seven": the admin fixes them in the Studio).

## Testing
- Pure tests (`node --test`): the whole-game offer numbers, the scoreboard's phase line and HTML, the shop-path rule.
- Browser checks at 402 × 874, 320 × 700 and 1440 × 900 against the dev server: page width equals the viewport; no
  team name overflows its box; pick, chip, filter and offer buttons are at least 44 px; first clip's top on the phone.
- `pnpm test` and `pnpm build` pass.
