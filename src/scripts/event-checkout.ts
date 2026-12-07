/**
 * Paying inside the event page: the cart asks /api/events/checkout for a Stripe Checkout session, the panel
 * ([data-checkout], a sheet on phones and a window above) shows Stripe's Embedded Checkout (Pix or card), and once
 * Stripe says it is done the panel asks /api/orders/<code> every 2 seconds until the order is paid, then shows the
 * downloads (renderOrder, shared with the order page). Stripe's form stays on screen during that wait, with the wait
 * below it: for Pix, Stripe may say "done" when it shows the QR code, which must stay visible until it is paid.
 *
 * The order code is the key to the downloads: it is kept in localStorage in the buyer store (buyer-store.ts) so a
 * reload or a later visit picks the wait or the downloads up again, and it never goes in the page's address or a log.
 *
 * The top half is pure (messages, the poll schedule) and tested in event-checkout.test.ts; the bottom half is the DOM.
 */
import type { StripeEmbeddedCheckout } from '@stripe/stripe-js';

import { money } from '../data/pricing.ts';
import { applyAnswer, isCode, type Buyer, type BuyerOrder, loadBuyer, orderForEvent, saveBuyer } from './buyer-store.ts';
import { track } from './funnel.ts';
import { renderOrder, type OrderAnswer } from './order-view.ts';

// ---- Pure ---------------------------------------------------------------------------------------------------------

export const POLL_EVERY_MS = 2_000;
/** Cards are paid within seconds: still pending after this, it is a Pix on its way. */
export const PIX_HINT_AFTER_MS = 15_000;
/** The wait after Stripe's "done": then the polling stops and the panel shows "Já fiz o pagamento". */
export const WAIT_LIMIT_MS = 10 * 60_000;
/** How long "Já fiz o pagamento" polls again before showing the button again. */
export const RETRY_LIMIT_MS = 2 * 60_000;

export const SOON = 'A compra abre em breve. Seus clipes escolhidos ficam guardados nesta página.';
export const FAILED = 'Não deu para abrir o pagamento. Tente de novo.';
export const OFFLINE = 'Sem conexão. Tente de novo.';
const CONFIRMING = 'Confirmando o pagamento…';
const WAITING_PIX = 'Aguardando o Pix…';

/**
 * A kept order on the page's start. Pending and sent (a Pix was generated): the waiting panel opens. Pending but never
 * sent (Stripe's form was closed before paying, so there is no Pix to wait for): nothing shows, and the code stays
 * kept, so a later visit still finds the order if it was paid. Paid: the "Ver meus clipes" link. Anything else:
 * forget the code.
 */
export type Resume = 'panel' | 'none' | 'paid' | 'forget';
export function resumeAction(answer: OrderAnswer, submitted: boolean): Resume {
  if (answer.state === 'paid') return 'paid';
  if (answer.state === 'pending') return submitted ? 'panel' : 'none';
  return 'forget';
}

export type Failure = { text: string; totalCents?: number; unavailable?: string[] };

/** What the cart says when the checkout does not open, and what it has to change (a new total, clips to drop). */
export function checkoutFailure(status: number, body: unknown): Failure {
  const answer = (body && typeof body === 'object' ? body : {}) as { error?: unknown; totalCents?: unknown; clips?: unknown };
  switch (answer.error) {
    case 'price_changed':
      if (typeof answer.totalCents === 'number' && Number.isInteger(answer.totalCents) && answer.totalCents >= 0) {
        return {
          text: `O preço mudou para ${money(answer.totalCents)}. Confira o total e toque de novo.`,
          totalCents: answer.totalCents,
        };
      }
      return { text: FAILED };
    case 'clips_unavailable': {
      const ids = Array.isArray(answer.clips) ? answer.clips.filter((id): id is string => typeof id === 'string') : [];
      if (!ids.length) return { text: FAILED };
      const text =
        ids.length === 1
          ? '1 clipe saiu da venda e foi tirado do carrinho.'
          : `${ids.length} clipes saíram da venda e foram tirados do carrinho.`;
      return { text, unavailable: ids };
    }
    case 'sales_closed':
      return { text: 'As vendas deste evento terminaram.' };
    case 'currency_unsupported':
      return { text: 'A compra ainda não está disponível para este evento.' };
    case 'empty':
      return { text: 'Escolha pelo menos um clipe.' };
    case 'too_many':
      return { text: 'Escolha até 200 clipes por compra.' };
  }
  // The event is not found, or the functions are not deployed yet: the purchase is not open.
  if (status === 404) return { text: SOON };
  return { text: FAILED };
}

/** The checkout's success answer, or null. */
export function readOpened(status: number, body: unknown): { clientSecret: string; code: string } | null {
  if (status !== 200 || !body || typeof body !== 'object') return null;
  const { clientSecret, code } = body as { clientSecret?: unknown; code?: unknown };
  if (typeof clientSecret !== 'string' || !clientSecret || !isCode(code)) return null;
  return { clientSecret, code };
}

const STATES = new Set(['not_found', 'pending', 'expired', 'refunded', 'ended', 'paid']);
export function isOrderAnswer(body: unknown): body is OrderAnswer {
  return !!body && typeof body === 'object' && STATES.has((body as { state?: unknown }).state as string);
}

export function waitText(elapsedMs: number, hintAfterMs: number): string {
  return elapsedMs >= hintAfterMs ? WAITING_PIX : CONFIRMING;
}

export type Step =
  | { kind: 'wait'; text: string } // ask again in POLL_EVERY_MS
  | { kind: 'ask' } // stop; show "Já fiz o pagamento"
  | { kind: 'paid'; answer: OrderAnswer } // show the downloads, keep the code
  | { kind: 'over'; answer: OrderAnswer }; // expired, refunded, ended or unknown: say so, drop the code

/**
 * After one look at the order. `answer` is null when the look failed (no connection, the server's error): that look
 * is skipped and the next tick tries again. `elapsedMs` counts from the start of this wait, `limitMs` ends it.
 */
export function afterPoll(answer: OrderAnswer | null, elapsedMs: number, limitMs: number, hintAfterMs: number): Step {
  if (answer?.state === 'paid') return { kind: 'paid', answer };
  if (answer && answer.state !== 'pending') return { kind: 'over', answer };
  if (elapsedMs >= limitMs) return { kind: 'ask' };
  return { kind: 'wait', text: waitText(elapsedMs, hintAfterMs) };
}

/**
 * The panel's views. 'pay': Stripe's form. 'paying': Stripe's form, with the wait below it (after Stripe's "done",
 * until the order is paid). 'wait': the wait alone (a kept order picked up again). 'order': the order.
 */
export type View = 'pay' | 'paying' | 'wait' | 'order';
export function viewParts(view: View): { mount: boolean; wait: boolean; order: boolean } {
  return { mount: view === 'pay' || view === 'paying', wait: view === 'paying' || view === 'wait', order: view === 'order' };
}

/**
 * The cart's link once the panel closes: an order whose Pix was generated (after Stripe's "done") keeps its way back,
 * "Conferir meu Pix", until the page is reloaded. A form closed before paying leaves nothing to check: no link, and
 * the cart pays again with a new form.
 */
export function linkOnClose(hasOrder: boolean, link: 'paid' | 'pending' | null, submitted: boolean): 'paid' | 'pending' | null {
  return hasOrder && link === null && submitted ? 'pending' : link;
}

/** How long "Conferir meu Pix" asks before offering "Já paguei" and "Gerar um novo Pix". */
export const CHECK_LIMIT_MS = 20_000;

// ---- DOM ----------------------------------------------------------------------------------------------------------

export interface CheckoutHooks {
  /** The event's slug, for the "Ver o evento" link of an expired order. */
  eventSlug?: string;
  /** The event's name, kept with the order for "Meus clipes". */
  eventName?: string;
  /** The order is paid: empty the cart. */
  onPaid?(): void;
  /** "Gerar um novo Pix": the cart's drawer opens again, to pay with a new form. */
  onPayAgain?(): void;
  /** The "Ver meus clipes" link in the cart area appeared or went away. */
  onChange?(): void;
}

export interface OpenCheckout extends CheckoutHooks {
  eventId: string;
  clips: string[];
  expectedCents: number;
  onPriceChanged(totalCents: number): void;
  onUnavailable(ids: string[]): void;
  onPaid(): void;
}

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector);
const publishableKey = (): string => import.meta.env.PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '';

let embedded: StripeEmbeddedCheckout | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Bumped to cancel a wait: a tick from an older wait does nothing. */
let run = 0;
let hooks: CheckoutHooks = {};
let active: { eventId: string; code: string; submitted: boolean } | null = null;
let returnTo: HTMLElement | null = null;
let linkState: 'paid' | 'pending' | null = null;

function panel() {
  const dialog = $<HTMLDialogElement>('[data-checkout]');
  if (!dialog) return null;
  return {
    dialog,
    mount: $('[data-checkout-mount]', dialog)!,
    wait: $('[data-checkout-wait]', dialog)!,
    status: $('[data-checkout-status]', dialog)!,
    spinner: $('[data-checkout-spinner]', dialog)!,
    ask: $('[data-checkout-ask]', dialog)!,
    order: $('[data-checkout-order]', dialog)!,
    page: $<HTMLAnchorElement>('[data-checkout-page]', dialog)!,
  };
}
type Panel = NonNullable<ReturnType<typeof panel>>;

function readStored(eventId: string): { code: string; submitted: boolean } | null {
  const order = orderForEvent(loadBuyer(), eventId);
  return order ? { code: order.code, submitted: order.submitted } : null;
}
/**
 * Notes an order as waiting for payment. An order already stored as paid (or any other known state) is never taken
 * back to pending: the buyer comes back unchanged.
 */
export function keepPending(
  buyer: Buyer,
  code: string,
  base: Partial<Pick<BuyerOrder, 'eventId' | 'eventSlug' | 'eventName' | 'submitted'>>,
  now: Date,
): Buyer {
  const existing = buyer.orders.find((o) => o.code === code);
  if (existing && existing.state !== 'pending') return buyer;
  return applyAnswer(buyer, code, { state: 'pending' }, base, now);
}
function keepCode(eventId: string, code: string, submitted: boolean) {
  const base = { eventId, eventSlug: hooks.eventSlug ?? '', eventName: hooks.eventName ?? '', submitted };
  saveBuyer(keepPending(loadBuyer(), code, base, new Date()));
}

async function fetchOrder(code: string): Promise<OrderAnswer | null> {
  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(code)}`, { cache: 'no-store' });
    const body: unknown = await response.json().catch(() => null);
    if (!isOrderAnswer(body)) return null;
    // What the server says goes into the buyer store (a pending answer says nothing new).
    if (body.state !== 'pending') {
      const base = { eventSlug: hooks.eventSlug ?? '', eventName: hooks.eventName ?? '' };
      saveBuyer(applyAnswer(loadBuyer(), code, body, base, new Date()));
    }
    return body;
  } catch {
    return null;
  }
}

/** The cart area's way back to the order: "Ver meus clipes" once paid, "Conferir meu Pix" while a Pix waits. */
function showOrderLink(state: 'paid' | 'pending' | null) {
  const link = $<HTMLButtonElement>('[data-order-link]');
  linkState = state;
  if (!link) return;
  link.hidden = state === null;
  if (state) $('[data-order-link-label]', link)!.textContent = state === 'paid' ? 'Ver meus clipes' : 'Conferir meu Pix';
  hooks.onChange?.();
}

/** One view at a time (see View): Stripe's form, the wait (with its status line and, at the end, the button), both, or the order. */
function show(p: Panel, view: View) {
  const parts = viewParts(view);
  p.mount.hidden = !parts.mount;
  p.wait.hidden = !parts.wait;
  p.order.hidden = !parts.order;
  // Below Stripe's form the wait sits closer.
  p.wait.classList.toggle('py-10', view !== 'paying');
  p.wait.classList.toggle('pt-6', view === 'paying');
  p.page.hidden = true;
  p.ask.hidden = true;
}

function stopWaiting() {
  run++;
  clearTimeout(timer);
}

function destroyEmbedded() {
  try {
    embedded?.destroy();
  } catch {}
  embedded = null;
}

function openDialog(p: Panel) {
  if (p.dialog.open) return;
  const focused = document.activeElement;
  returnTo = focused instanceof HTMLElement && focused !== document.body ? focused : null;
  p.dialog.showModal();
  document.documentElement.style.overflow = 'hidden';
}

function landed(p: Panel, step: Exclude<Step, { kind: 'wait' } | { kind: 'ask' }>) {
  if (!active) return;
  const { eventId, code } = active;
  // Paid or over: Stripe's form (and a Pix code in it) is no longer needed.
  destroyEmbedded();
  show(p, 'order');
  // Only the wait that saw the payment shows "Pagamento confirmado"; a later look is the plain order.
  const justPaid = step.kind === 'paid' && linkState !== 'paid';
  renderOrder(p.order, step.answer, { eventSlug: hooks.eventSlug, justPaid, code });
  if (step.kind === 'paid') {
    // The receipt's address, to come back to the downloads from another device.
    p.page.href = `/orders/${code}`;
    p.page.hidden = false;
    // Only the wait that saw the payment empties the cart: a later look must not take a new cart away.
    showOrderLink('paid');
    if (justPaid) hooks.onPaid?.();
  } else {
    // fetchOrder already folded the answer into the store (expired removes it; ended and refunded stay listed).
    active = null;
    showOrderLink(null);
  }
}

/** Asks for the order every 2 seconds until it is paid or gone, or `limitMs` passes (then the button). */
function startWaiting(p: Panel, limitMs: number, hintAfterMs: number, firstText = waitText(0, hintAfterMs)) {
  if (!active) return;
  stopWaiting();
  const mine = run;
  const code = active.code;
  const started = Date.now();
  // Stripe's form still mounted (after its "done"): it stays, the wait goes below it.
  show(p, embedded ? 'paying' : 'wait');
  p.spinner.hidden = false;
  p.status.textContent = firstText;
  const tick = async () => {
    const answer = await fetchOrder(code);
    if (mine !== run) return;
    const step = afterPoll(answer, Date.now() - started, limitMs, hintAfterMs);
    if (step.kind === 'wait') {
      p.status.textContent = step.text;
      timer = setTimeout(tick, POLL_EVERY_MS);
    } else if (step.kind === 'ask') {
      p.ask.hidden = false;
      p.spinner.hidden = true;
      p.status.textContent = WAITING_PIX;
      $<HTMLButtonElement>('[data-checkout-recheck]', p.ask)?.focus();
    } else {
      landed(p, step);
    }
  };
  void tick();
}

let wired = false;
function wire(p: Panel) {
  if (wired) return;
  wired = true;
  p.dialog.addEventListener('close', () => {
    // The close event comes a task later: if the panel was opened again meanwhile, its new wait stays.
    if (p.dialog.open) return;
    // The wait stops; the code stays, so the next visit (or the cart's link) picks it up again.
    stopWaiting();
    destroyEmbedded();
    // An order still open keeps a way back from the cart.
    if (active) {
      const link = linkOnClose(true, linkState, active.submitted);
      if (link !== linkState) showOrderLink(link);
    }
    document.documentElement.style.overflow = '';
    const back = returnTo?.isConnected && returnTo.offsetParent !== null ? returnTo : $('[data-order-link]:not([hidden])');
    back?.focus();
    returnTo = null;
  });
  // A click on the backdrop (outside the panel) closes it.
  p.dialog.addEventListener('click', (e) => {
    if (e.target === p.dialog) p.dialog.close();
  });
  $('[data-checkout-close]', p.dialog)?.addEventListener('click', () => p.dialog.close());
  $('[data-checkout-recheck]', p.dialog)?.addEventListener('click', () => startWaiting(p, RETRY_LIMIT_MS, 0));
  // "Gerar um novo Pix": the panel closes and the cart's drawer opens, to pay again with a new form.
  $('[data-checkout-again]', p.dialog)?.addEventListener('click', () => {
    p.dialog.close();
    hooks.onPayAgain?.();
  });
  $('[data-order-link]')?.addEventListener('click', () => {
    if (!active) return;
    openDialog(p);
    // A fresh look: the download links are signed for 15 minutes only. A paid order shows at once; a Pix not paid
    // yet gets a short look, then the two ways on (already paid, or a new Pix), not a spinner that never ends.
    if (linkState === 'paid') startWaiting(p, WAIT_LIMIT_MS, 0, '');
    else startWaiting(p, CHECK_LIMIT_MS, 0, WAITING_PIX);
  });
}

/**
 * Opens the payment for the cart. Answers the message to show in the cart when it could not open (and has already
 * told the page what to change), or null when the panel is open.
 */
export async function openCheckout(a: OpenCheckout): Promise<string | null> {
  const p = panel();
  const key = publishableKey();
  // No key yet (or no panel): the purchase is not open, as before the checkout existed.
  if (!p || !key) return SOON;
  hooks = { eventSlug: a.eventSlug ?? hooks.eventSlug, eventName: a.eventName ?? hooks.eventName, onPaid: a.onPaid, onChange: a.onChange ?? hooks.onChange, onPayAgain: a.onPayAgain ?? hooks.onPayAgain };
  wire(p);

  let status: number;
  let body: unknown;
  try {
    const response = await fetch('/api/events/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: a.eventId, clips: a.clips, expectedCents: a.expectedCents }),
    });
    status = response.status;
    body = await response.json().catch(() => null);
  } catch {
    return OFFLINE;
  }
  const opened = readOpened(status, body);
  if (!opened) {
    const failure = checkoutFailure(status, body);
    if (failure.totalCents !== undefined) a.onPriceChanged(failure.totalCents);
    if (failure.unavailable) a.onUnavailable(failure.unavailable);
    return failure.text;
  }

  stopWaiting();
  destroyEmbedded();
  // The code is kept only once Stripe's form is on screen: a Stripe.js that fails to load or mount leaves nothing
  // behind (an order kept from before stays as it was).
  try {
    const { loadStripe } = await import('@stripe/stripe-js');
    const stripe = await loadStripe(key);
    if (!stripe) return FAILED;
    const checkout = await stripe.createEmbeddedCheckoutPage({
      fetchClientSecret: async () => opened.clientSecret,
      onComplete: () => {
        // Stripe's form stays mounted: for Pix it holds the QR code / copia-e-cola until the order is paid. The wait
        // shows below it; landed() takes the form away once the order is paid (or over), and closing the panel too.
        // Sent: from now on a reload opens the wait again.
        keepCode(a.eventId, opened.code, true);
        if (active) active.submitted = true;
        track('checkout_sent', { event: a.eventSlug ?? '' });
        startWaiting(p, WAIT_LIMIT_MS, PIX_HINT_AFTER_MS);
      },
    });
    embedded = checkout;
    show(p, 'pay');
    openDialog(p);
    checkout.mount(p.mount);
  } catch {
    destroyEmbedded();
    if (p.dialog.open) p.dialog.close();
    return FAILED;
  }
  active = { eventId: a.eventId, code: opened.code, submitted: false };
  keepCode(a.eventId, opened.code, false);
  showOrderLink(null);
  return null;
}

/**
 * On the page's start: an order kept for this event picks up where it was (see resumeAction). Without an answer
 * (offline, server error) the code is kept for the next visit.
 */
export function resumeOrder(eventId: string, given: CheckoutHooks = {}): void {
  hooks = { ...hooks, ...given };
  const stored = readStored(eventId);
  const p = panel();
  if (!stored || !p) return;
  const { code } = stored;
  wire(p);
  void (async () => {
    const answer = await fetchOrder(code);
    // A checkout opened meanwhile has its own code.
    if (!answer || (active && active.code !== code)) return;
    const action = resumeAction(answer, stored.submitted);
    // fetchOrder already stored the answer: the store needs nothing more. A form closed before paying shows nothing.
    if (action === 'forget' || action === 'none') return;
    active = { eventId, code, submitted: stored.submitted };
    showOrderLink(action === 'paid' ? 'paid' : 'pending');
    if (action === 'panel') {
      openDialog(p);
      startWaiting(p, WAIT_LIMIT_MS, 0);
    }
  })();
}
