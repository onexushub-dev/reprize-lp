/**
 * Meus clipes (/my-clips): the orders this browser keeps in the buyer store, in one list with no per-event headings
 * (each row names its event). Orders of the same event sit next to each other, the events in the order of their
 * newest purchase and each event's orders newest first. Each row is a <details> that asks /api/orders/<code> for its
 * downloads when opened. The order code is the key to the downloads: it stays in the
 * buyer store and in those requests, never in this page's address, a log or a data attribute. Everything from the
 * store or the server goes into the DOM with textContent and attributes, never innerHTML.
 *
 * What each row says (labels, dates, which one starts open) is pure and tested in my-clips-model.test.ts.
 */
import { applyAnswer, groupByEvent, loadBuyer, maskEmail, saveBuyer, serverAnswer, signOut, type BuyerOrder } from './buyer-store.ts';
import { MY_CLIPS_COPY, openOrderCode, pendingCodes, rowModel, type Row } from './my-clips-model.ts';
import { renderOrder, type OrderAnswer } from './order-view.ts';

/** An answer this recent is shown again without asking (a list re-rendered after the pending refresh). */
const REUSE_MS = 60_000;

const answers = new Map<string, { answer: OrderAnswer; at: number }>();
/** Requests on their way, shared: a row re-rendered while its order is being asked does not ask again. */
const inFlight = new Map<string, Promise<OrderAnswer | null>>();
/** Orders the visitor has open, kept across re-renders of the list. */
const openCodes = new Set<string>();
/**
 * Bumped by "Sair": an answer that arrives after it belongs to the signed-out buyer and must neither be stored (it
 * would write the e-mail and the order back) nor drawn.
 */
let generation = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function icon(shapes: [string, Record<string, string>][], className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const attributes = { viewBox: '0 0 24 24', class: className, fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
  for (const [tag, shapeAttributes] of shapes) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(shapeAttributes)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}
const clock = () => icon([['circle', { cx: '12', cy: '12', r: '9' }], ['path', { d: 'M12 7v5l3 2' }]], 'size-4 shrink-0');
const chevron = () => icon([['path', { d: 'm9 6 6 6-6 6' }]], 'text-muted size-5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none');

/** The order's state from the server, or null when it could not be asked (no connection, the server's error). */
function fetchAnswer(code: string): Promise<OrderAnswer | null> {
  let request = inFlight.get(code);
  if (!request) {
    const mine: Promise<OrderAnswer | null> = askServer(code).finally(() => {
      if (inFlight.get(code) === mine) inFlight.delete(code);
    });
    request = mine;
    inFlight.set(code, request);
  }
  return request;
}

async function askServer(code: string): Promise<OrderAnswer | null> {
  const asked = generation;
  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(code)}`, { cache: 'no-store' });
    // Only what the server said about the order: a rate limit or an error is "could not ask", never not_found.
    const body = serverAnswer(response.status, await response.json().catch(() => null));
    if (!body) return null;
    if (asked === generation) answers.set(code, { answer: body, at: Date.now() });
    return body;
  } catch {
    return null;
  }
}

/**
 * Folds the answer into the store; the order as stored now, or null when the answer removed it (expired). Does
 * nothing (null) when the buyer signed out since `asked`.
 */
function remember(code: string, answer: OrderAnswer, asked: number): BuyerOrder | null {
  if (asked !== generation) return null;
  const buyer = applyAnswer(loadBuyer(), code, answer, {}, new Date());
  saveBuyer(buyer);
  return buyer.orders.find((o) => o.code === code) ?? null;
}

function fillSummary(summary: HTMLElement, row: Row): void {
  // Phones (from 320 px): name, meta and deadline take the width beside the chevron and the badge sits on its own line
  // below them, so neither a long name nor "Aguardando pagamento" pushes anything off screen. From sm the badge moves
  // to the right of the name, as in the design.
  const text = el('div', 'col-start-1 row-start-1 min-w-0');
  // Long event names wrap.
  text.append(el('p', 'text-lg leading-snug font-extrabold [overflow-wrap:anywhere]', row.title));
  if (row.meta) text.append(el('p', 'text-muted text-sm', row.meta));
  if (row.deadline) {
    const deadline = el('p', 'text-muted mt-2 flex items-center gap-2 text-sm');
    deadline.append(clock(), row.deadline);
    text.append(deadline);
  }
  const badge = el(
    'span',
    `${row.paid ? 'bg-emerald-500/15 text-emerald-400' : 'bg-line text-muted'} col-start-1 row-start-2 justify-self-start rounded-full px-3 py-1 text-sm font-extrabold whitespace-nowrap sm:col-start-2 sm:row-start-1 sm:self-start sm:justify-self-end`,
    row.label,
  );
  const arrow = chevron();
  arrow.classList.add('col-start-2', 'row-span-2', 'row-start-1', 'self-center', 'sm:col-start-3', 'sm:row-span-1');
  summary.replaceChildren(text, badge, arrow);
}

function orderRow(order: BuyerOrder): HTMLDetailsElement {
  const details = el('details', 'group border-line bg-surface open:border-amber/60 rounded-3xl border transition-colors motion-reduce:transition-none');
  const summary = el(
    'summary',
    'focus-visible:outline-amber hover:bg-line/30 grid min-h-[64px] cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-3xl p-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden',
  );
  fillSummary(summary, rowModel(order, new Date()));
  const body = el('div', 'px-4 pb-4');
  details.append(summary, body);

  let busy = false;
  let shownAt = 0;
  const show = (answer: OrderAnswer) => {
    renderOrder(body, answer, { eventSlug: order.eventSlug || undefined, hideMyClipsHint: true });
    shownAt = Date.now();
  };
  const load = async () => {
    const kept = answers.get(order.code);
    if (kept && Date.now() - kept.at < REUSE_MS) return show(kept.answer);
    busy = true;
    if (!body.childElementCount) body.replaceChildren(el('div', 'skeleton h-24 rounded-2xl'));
    const asked = generation;
    const answer = await fetchAnswer(order.code);
    busy = false;
    // Signed out meanwhile: this row is gone from the page and the order from the store.
    if (asked !== generation) return;
    if (!answer) {
      body.replaceChildren(el('p', 'text-muted text-[15px] leading-6', MY_CLIPS_COPY.loadFailed));
      shownAt = 0;
      return;
    }
    show(answer);
    // The row follows what the server said; an order it no longer knows (expired) reads Expirado until the next visit.
    const stored = remember(order.code, answer, asked);
    fillSummary(summary, rowModel(stored ?? { ...order, state: 'ended' }, new Date()));
  };
  const onOpen = () => {
    // Download links last 15 minutes: an order opened again after 10 asks for fresh ones.
    if (!busy && (shownAt === 0 || Date.now() - shownAt > 10 * 60_000)) void load();
  };
  details.addEventListener('toggle', () => {
    if (details.open) {
      openCodes.add(order.code);
      onOpen();
    } else {
      openCodes.delete(order.code);
    }
  });
  if (openCodes.has(order.code)) {
    details.open = true;
    onOpen();
  }
  return details;
}

function render(root: HTMLElement, asked = generation): void {
  if (asked !== generation) return;
  const buyer = loadBuyer();
  const nodes: HTMLElement[] = [];
  if (buyer.email) {
    const who = el('p', 'text-muted mt-1 flex flex-wrap items-center gap-x-1 text-[15px]');
    const out = el(
      'button',
      'text-amber focus-visible:outline-amber inline-flex min-h-[44px] cursor-pointer items-center rounded font-bold underline focus-visible:outline-2 focus-visible:outline-offset-2',
      MY_CLIPS_COPY.signOut,
    );
    out.type = 'button';
    out.addEventListener('click', () => {
      generation += 1;
      signOut();
      answers.clear();
      inFlight.clear();
      openCodes.clear();
      document.querySelectorAll<HTMLElement>('[data-my-clips-dot]').forEach((dot) => (dot.hidden = true));
      render(root);
      root.parentElement?.querySelector<HTMLElement>('h1')?.focus();
    });
    const you = el('span', '', MY_CLIPS_COPY.you);
    you.append(el('strong', 'text-current', maskEmail(buyer.email)));
    who.append(you, el('span', '', '·'), out);
    nodes.push(who);
  }
  if (!buyer.orders.length) {
    nodes.push(el('p', 'text-muted mt-6 text-[15px] leading-6', MY_CLIPS_COPY.empty));
  } else {
    const list = el('div', 'mt-6 flex flex-col gap-3');
    for (const group of groupByEvent(buyer.orders)) for (const order of group.orders) list.append(orderRow(order));
    nodes.push(list);
  }
  root.replaceChildren(...nodes);
}

/** Asks again about every order still waiting for payment: a finished one turns Pago, an abandoned one goes away. */
async function refreshPending(root: HTMLElement): Promise<void> {
  const asked = generation;
  const results = await Promise.all(
    pendingCodes(loadBuyer().orders).map(async (code) => {
      const answer = await fetchAnswer(code);
      if (!answer || answer.state === 'pending' || asked !== generation) return false;
      remember(code, answer, asked);
      return true;
    }),
  );
  if (results.some(Boolean)) render(root, asked);
}

export function startMyClips(root: HTMLElement): void {
  const code = openOrderCode(loadBuyer().orders, new Date());
  if (code) openCodes.add(code);
  render(root);
  void refreshPending(root);
}
