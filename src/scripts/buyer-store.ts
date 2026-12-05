/**
 * What this browser knows about its purchases: the buyer's e-mail and the list of orders (code, event, state), kept in
 * localStorage under one key. The order code is the key to the downloads (a bearer credential): it stays here and in
 * requests to /api/orders, never in a log, an analytics event or a referrer.
 *
 * Everything here is pure except the three storage wrappers at the bottom, which swallow storage errors (private
 * mode, blocked storage, a full quota) and read `localStorage` only when called.
 */
import type { OrderAnswer } from './order-view.ts';

export const BUYER_KEY = 'reprize-buyer';
export const LEGACY_PREFIX = 'reprize-order-';
export const MAX_ORDERS = 50;

export type StoredState = 'pending' | 'paid' | 'ended' | 'refunded';
export type BuyerOrder = {
  code: string;
  eventId: string | null;
  eventSlug: string;
  eventName: string;
  state: StoredState;
  downloadUntil: string | null;
  clipCount: number | null;
  submitted: boolean;
  savedAt: string;
};
export type Buyer = { email: string | null; orders: BuyerOrder[] };

export const isCode = (value: unknown): value is string => typeof value === 'string' && /^[0-9A-Za-z]{22}$/.test(value);

const STATES: readonly string[] = ['pending', 'paid', 'ended', 'refunded'];
const emptyBuyer = (): Buyer => ({ email: null, orders: [] });

/**
 * The older per-event storage (`reprize-order-<eventId>`): the code, and whether Stripe said the payment was sent
 * (`onComplete`). A plain code counts as not sent. Anything else is unreadable: null.
 */
export function parseStored(raw: string | null): { code: string; submitted: boolean } | null {
  if (raw === null) return null;
  if (isCode(raw)) return { code: raw, submitted: false };
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object') {
      const { code, submitted } = value as { code?: unknown; submitted?: unknown };
      if (isCode(code)) return { code, submitted: submitted === true };
    }
  } catch {}
  return null;
}

function toOrder(value: unknown): BuyerOrder | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  if (!isCode(o.code)) return null;
  if (typeof o.state !== 'string' || !STATES.includes(o.state)) return null;
  if (typeof o.eventSlug !== 'string' || typeof o.eventName !== 'string') return null;
  if (o.eventId !== null && typeof o.eventId !== 'string') return null;
  if (o.downloadUntil !== null && typeof o.downloadUntil !== 'string') return null;
  if (o.clipCount !== null && typeof o.clipCount !== 'number') return null;
  if (typeof o.savedAt !== 'string' || Number.isNaN(Date.parse(o.savedAt))) return null;
  return {
    code: o.code,
    eventId: o.eventId,
    eventSlug: o.eventSlug,
    eventName: o.eventName,
    state: o.state as StoredState,
    downloadUntil: o.downloadUntil,
    clipCount: o.clipCount,
    submitted: o.submitted === true,
    savedAt: o.savedAt,
  };
}

const newestFirst = (orders: BuyerOrder[]) =>
  [...orders].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt)).slice(0, MAX_ORDERS);

/** Reads the stored buyer. Never throws: anything unreadable is an empty buyer, a malformed order is dropped. */
export function parseBuyer(raw: string | null): Buyer {
  if (raw === null) return emptyBuyer();
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyBuyer();
    const { email, orders } = value as { email?: unknown; orders?: unknown };
    const list = Array.isArray(orders) ? orders.map(toOrder).filter((o): o is BuyerOrder => o !== null) : [];
    return { email: typeof email === 'string' && email ? email : null, orders: list };
  } catch {
    return emptyBuyer();
  }
}

export function removeOrder(buyer: Buyer, code: string): Buyer {
  return { ...buyer, orders: buyer.orders.filter((o) => o.code !== code) };
}

/** Folds what the server said about an order into the buyer (see the rules in the plan). */
export function applyAnswer(
  buyer: Buyer,
  code: string,
  answer: OrderAnswer,
  base: Partial<Pick<BuyerOrder, 'eventId' | 'eventSlug' | 'eventName' | 'submitted'>>,
  now: Date,
): Buyer {
  if (answer.state === 'expired' || answer.state === 'not_found') return removeOrder(buyer, code);
  const existing = buyer.orders.find((o) => o.code === code);
  if (!existing && (answer.state === 'pending' || answer.state === 'refunded') && !base.eventId) return buyer;

  const order: BuyerOrder = existing
    ? { ...existing }
    : {
        code,
        eventId: base.eventId ?? null,
        eventSlug: base.eventSlug ?? '',
        eventName: base.eventName ?? '',
        state: answer.state,
        downloadUntil: null,
        clipCount: null,
        submitted: false,
        savedAt: now.toISOString(),
      };
  if (existing) {
    if (base.submitted !== undefined) order.submitted = base.submitted;
    if (!order.eventSlug && base.eventSlug) order.eventSlug = base.eventSlug;
    if (!order.eventName && base.eventName) order.eventName = base.eventName;
  } else if (base.submitted !== undefined) {
    order.submitted = base.submitted;
  }
  order.state = answer.state;

  let email = buyer.email;
  if (answer.state === 'paid' || answer.state === 'ended') {
    order.eventSlug = answer.event.slug;
    order.eventName = answer.event.name;
    order.downloadUntil = answer.downloadUntil;
    if (answer.state === 'paid') order.clipCount = answer.items.reduce((sum, item) => sum + item.files.length, 0);
    if (answer.email) email = answer.email;
  }
  return { email, orders: newestFirst([...buyer.orders.filter((o) => o.code !== code), order]) };
}

const ANSWER_STATES: readonly string[] = ['not_found', 'pending', 'expired', 'refunded', 'ended', 'paid'];

/**
 * The order's state as the server actually gave it, or null when the response says nothing about the order (a rate
 * limit, a bad request, an auth or server error, an unreadable body). Only such an answer may go into applyAnswer:
 * a stand-in `not_found` there would delete the stored order. A 404 counts only when it says `not_found`.
 */
export function serverAnswer(status: number, body: unknown): OrderAnswer | null {
  if (!body || typeof body !== 'object') return null;
  const state = (body as { state?: unknown }).state;
  if (typeof state !== 'string' || !ANSWER_STATES.includes(state)) return null;
  if (status === 200 || (status === 404 && state === 'not_found')) return body as OrderAnswer;
  return null;
}

/** The newest pending or paid order of the event. */
export function orderForEvent(buyer: Buyer, eventId: string): BuyerOrder | null {
  const found = newestFirst(buyer.orders).find((o) => o.eventId === eventId && (o.state === 'pending' || o.state === 'paid'));
  return found ?? null;
}

export function groupByEvent(orders: BuyerOrder[]): { eventSlug: string; eventName: string; orders: BuyerOrder[] }[] {
  const groups: { eventSlug: string; eventName: string; orders: BuyerOrder[] }[] = [];
  for (const order of orders) {
    const group = groups.find((g) => g.eventSlug === order.eventSlug);
    if (group) group.orders.push(order);
    else groups.push({ eventSlug: order.eventSlug, eventName: order.eventName, orders: [order] });
  }
  return groups;
}

export function stateLabel(order: BuyerOrder, now: Date): 'Pago' | 'Aguardando pagamento' | 'Reembolsado' | 'Expirado' {
  switch (order.state) {
    case 'pending':
      return 'Aguardando pagamento';
    case 'refunded':
      return 'Reembolsado';
    case 'ended':
      return 'Expirado';
    default: {
      const until = order.downloadUntil ? Date.parse(order.downloadUntil) : NaN;
      return Number.isFinite(until) && until <= now.getTime() ? 'Expirado' : 'Pago';
    }
  }
}

/** `Marcus@Gmail.com` -> `m•••@gmail.com`. */
export function maskEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const at = clean.lastIndexOf('@');
  if (at < 1) return clean;
  return `${clean[0]}•••${clean.slice(at)}`;
}

/** Legacy per-event entries become pending orders, unless their code is already listed. */
export function migrateLegacy(buyer: Buyer, entries: [key: string, raw: string][], now: Date): Buyer {
  let orders = buyer.orders;
  for (const [key, raw] of entries) {
    if (!key.startsWith(LEGACY_PREFIX)) continue;
    const eventId = key.slice(LEGACY_PREFIX.length);
    const stored = parseStored(raw);
    if (!eventId || !stored || orders.some((o) => o.code === stored.code)) continue;
    orders = [
      ...orders,
      {
        code: stored.code,
        eventId,
        eventSlug: '',
        eventName: '',
        state: 'pending',
        downloadUntil: null,
        clipCount: null,
        submitted: stored.submitted,
        savedAt: now.toISOString(),
      },
    ];
  }
  return orders === buyer.orders ? buyer : { ...buyer, orders: newestFirst(orders) };
}

// ---- Storage ------------------------------------------------------------------------------------------------------

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** The stored buyer, with the legacy per-event keys folded in (and removed). */
export function loadBuyer(storage: Storage | undefined = defaultStorage()): Buyer {
  try {
    if (!storage) return emptyBuyer();
    let buyer = parseBuyer(storage.getItem(BUYER_KEY));
    const legacy: [string, string][] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(LEGACY_PREFIX)) legacy.push([key, storage.getItem(key) ?? '']);
    }
    if (legacy.length) {
      buyer = migrateLegacy(buyer, legacy, new Date());
      saveBuyer(buyer, storage);
      for (const [key] of legacy) storage.removeItem(key);
    }
    return buyer;
  } catch {
    return emptyBuyer();
  }
}

export function saveBuyer(buyer: Buyer, storage: Storage | undefined = defaultStorage()): void {
  try {
    storage?.setItem(BUYER_KEY, JSON.stringify(buyer));
  } catch {}
}

export function signOut(storage: Storage | undefined = defaultStorage()): void {
  try {
    storage?.removeItem(BUYER_KEY);
  } catch {}
}
