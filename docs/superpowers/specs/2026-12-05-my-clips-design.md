# My clips: clear downloads after payment, and finding purchases again

Date: 2026-12-05. Status: approved in conversation, awaiting review of this text.
Repositories: site `reprize-lp` (most of the work) and backend `reprize` (Supabase Edge Functions).
Builds on: `reprize/docs/superpowers/specs/2026-12-04-event-clip-checkout-design.md` (the checkout, live since 2026-12-05).

## Problem

Seen in the first production purchase:

1. After paying, it is not clear that the clips are ready, where they are, or that "Original" and "Modo Foco" are the
   two downloads. The two buttons read as filters.
2. Finding a purchase again is hard. Today the only ways back are the link in Stripe's receipt and "Ver meus clipes" on
   the event page, which works only in the browser that bought, and only for one order per event.

## Goal and success

- Right after payment the buyer sees, without thinking, that payment worked, that the clips are ready, and what each
  download button gives.
- The buyer finds every purchase again from any page of the site on the device they bought on, and on another device
  through their e-mail, without an account or a password.

## Decisions (from the conversation)

- The e-mail used at checkout works as the buyer's identity, like a login ID. It is remembered on the device after the
  first purchase and shown in the site's header.
- No e-mail sending of our own. To prove a person owns an e-mail on a new device, **Stripe resends the receipt** of each
  purchase, and the receipt carries the order link.
- References: Fotop (sports event photos: "meus pedidos" plus the order link by e-mail), Gumroad (purchases tied to the
  buying e-mail, shown in a Library), Baymard and digital-goods guidance (download on the confirmation screen, re-download
  days later, explicit link expiry, no forced account).

## 1. The success state (payment panel and order page)

One shared view (`src/scripts/order-view.ts`) renders both places.

**Header.** A check icon and "Pagamento confirmado" with the subtitle "Seus clipes estão prontos para baixar." On the
order page reached later (not right after paying), the header is "Seus clipes" with no confirmation wording.

**One card per clip.**
- A thumbnail: the clip's cover from the public bucket (`cover_key`, served from `GALLERY_MEDIA_BASE`). A neutral
  placeholder if missing.
- The clip's name, and the game's name for clips bought as part of a whole game.
- Two download buttons, each with a download icon (SVG, same set as the site), full width on phones, at least 44 px tall:
  - Primary (amber): **"Baixar vertical · Modo Foco"**, caption "Segue a bola. Pronto para Stories e Reels."
  - Secondary (outlined): **"Baixar original"**, caption "Horizontal, como foi gravado."
  - A file that was removed shows "Arquivo indisponível" in place of its button (current behavior, new styling).

**A help strip under the cards.**
- "No celular, o vídeo vai para Downloads ou Arquivos."
- "Os links valem até <date>." The date already comes from the order (`downloadUntil`).
- "Você acha estes clipes depois em **Meus clipes**." Links to `/my-clips`.

**Motion and accessibility.** The check draws in once (≤ 300 ms) and not at all under `prefers-reduced-motion`. The
header receives focus when the view replaces the payment form, so screen readers announce it. Visible focus rings,
`cursor-pointer`, 4.5:1 contrast, and no layout shift when buttons change state.

Other states keep their wording and get the same layout: waiting for payment, expired, refunded, ended (files deleted).

## 2. The buyer on this device

**What is stored.** One localStorage entry, `reprize-buyer`:
`{ email: string, orders: { code, eventSlug, eventName, state, downloadUntil, savedAt }[] }`.
- Written when an order becomes paid in the panel, and when an order page is opened (the receipt link on a new device).
- The e-mail comes from the order answer (see §4). The newest e-mail wins if purchases used different ones; the orders
  of all e-mails stay listed.
- It replaces the current per-event key `reprize-order-<eventId>`. Existing per-event entries are read once and moved
  into the list, then removed. The event page's "Ver meus clipes" keeps working, reading the list.
- At most 50 orders, newest first. Expired and refunded orders stay listed (marked) until the buyer removes them or
  signs out.

**The header.** A "Meus clipes" link in the site header, on every page, always visible. When an e-mail is stored, the
link shows a small dot and the page shows "Você: m•••@gmail.com" with **"Não é você? Sair"**, which deletes the entry.

## 3. The "Meus clipes" page (`/my-clips`, noindex, out of the sitemap, no analytics)

- **With orders on this device:** orders grouped by event, newest first. Each row shows the event, the number of clips,
  the state (pago / aguardando pagamento / reembolsado / expirado) and the deadline. A paid order expands into the cards
  of §1, loaded from `/api/orders/<code>` when opened.
- **Always, below the list (or alone when there is none):** "Comprou em outro aparelho?" with an e-mail field and the
  button "Reenviar meus links". The answer is always the same, whatever happened: "Se houver compras com esse e-mail,
  reenviamos os recibos com os links. Confira também o spam." The button is disabled while sending.
- The page reads the stored data in the browser only. Nothing about the buyer is rendered on the server.

## 4. Backend (`reprize`)

**`order` returns two more fields** for paid and ended orders: `email` (the order's e-mail, already stored) and each
clip's `cover` (the clip's `cover_key`, or null). The order code is the bearer credential for this answer, as today.

**New function `order-recovery`** (`POST { email }`, `verify_jwt = false`, called through a site proxy
`/api/orders/recover`):
1. Normalize the e-mail (trim, lowercase). Answer 200 `{ ok: true }` in every case except a malformed request (400).
2. Rate limit: at most one resend per e-mail every 15 minutes. Kept as `orders.receipt_resent_at` on the orders it
   resends (the check reads the newest value among the e-mail's orders).
3. Find the e-mail's orders that are `paid` and inside the download window (`download_until > now()`), case-insensitive.
   At most 10, newest first.
4. For each, make Stripe resend the receipt to that e-mail through the order's payment intent's charge
   (`receipt_email`). See the verification step below.
5. Never log the e-mail or the order codes.

**Migration:** `orders.receipt_resent_at timestamptz` and an index on `lower(email)`.

**Stripe key.** The function updates charges, so the key needs **Charges: Write** (and read access to payment intents)
on top of Checkout Sessions: Write. The current live key has full access, so it works; a restricted key must add these.

**Verify first (a spike, before building §4's function).** In test mode, confirm that updating a charge's
`receipt_email` sends a receipt, and whether setting the **same** address sends it again. If the same address does not
trigger a send, the function must not do it by swapping addresses; then we stop and decide together. The rest of the
design (§1-§3) does not depend on this.

## 5. Text

- Privacy (pt-BR and en): the device keeps the purchase e-mail and the order list to show "Meus clipes"; "Sair" deletes
  them; asking for the links again makes Stripe resend the receipts.
- The site's copy stays in Portuguese for these screens (as the rest of the event pages).

## Out of scope

Our own e-mail sending; accounts in the app; downloading all clips as one zip; English copy for these screens; showing
file sizes.

## Testing

- Site: pure tests for the buyer store (migration of old keys, newest e-mail wins, cap at 50, sign out) and for the
  order view's model (which buttons and captions for each file state). Build and `pnpm test`.
- Backend: pure tests for the recovery's decisions (normalization, rate limit, which orders qualify, cap at 10) and the
  order answer's new fields. `deno test`.
- End to end on DEVL with Stripe test mode: a card purchase shows the new success state; `/my-clips` lists it; sign out
  clears it; opening the order link in a private window saves it there; the recovery request returns the neutral answer
  and, if the spike confirmed it, Stripe records a receipt send.
- Then on production with one low-value purchase, refunded afterwards.

## Amendment (2026-12-05, after the spike)

Stripe sends no receipts in test mode and, per its docs and forum, updating `receipt_email` sends a receipt only when the
address changes. The user chose: no `order-recovery` function. "Meus clipes" tells the buyer to find the Stripe receipt
in their inbox (with an "Abrir o Gmail" search link); opening the receipt's link on the new device saves the order there.
The `order` function still returns `email` and covers. Our own e-mail sending stays a possible later step.
