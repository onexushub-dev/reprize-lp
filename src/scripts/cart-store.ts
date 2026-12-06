/**
 * The event page's cart, kept on the device for 30 days per event (localStorage), so closing the Instagram or
 * WhatsApp browser does not lose it. Pure: the page passes the storage and the clock, so node --test can check it.
 *
 * - picked: the clips in the cart.
 * - chosen: the clips the buyer picked one by one (a game completed for them can go back to these).
 * - auto: games the cart completed because the whole game cost the same or less.
 * - keep: games the buyer asked to keep clip by clip ("Prefiro só os meus clipes").
 */
export const CART_DAYS = 30;
const DAY_MS = 864e5;

export type Cart = { picked: Set<string>; chosen: Set<string>; auto: Set<string>; keep: Set<string> };

export const emptyCart = (): Cart => ({ picked: new Set(), chosen: new Set(), auto: new Set(), keep: new Set() });

export const cartKey = (eventId: string) => `reprize-cart-${eventId}`;

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/**
 * A stored cart, or an empty one when it is missing, unreadable or older than 30 days. `clipExists` and `gameExists`
 * drop what the team took down meanwhile. An old cart (a bare list of ids, as the visit's storage kept it) is read as
 * clips picked one by one.
 */
export function parseCart(
  raw: string | null,
  now: number,
  clipExists: (id: string) => boolean,
  gameExists: (id: string) => boolean,
): Cart {
  if (!raw) return emptyCart();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return emptyCart();
  }
  if (Array.isArray(value)) {
    const ids = strings(value).filter(clipExists);
    return { picked: new Set(ids), chosen: new Set(ids), auto: new Set(), keep: new Set() };
  }
  if (!value || typeof value !== 'object') return emptyCart();
  const v = value as Record<string, unknown>;
  const savedAt = typeof v.savedAt === 'number' ? v.savedAt : 0;
  if (now - savedAt > CART_DAYS * DAY_MS) return emptyCart();
  const picked = strings(v.picked).filter(clipExists);
  return {
    picked: new Set(picked),
    chosen: new Set(strings(v.chosen).filter((id) => picked.includes(id))),
    auto: new Set(strings(v.auto).filter(gameExists)),
    keep: new Set(strings(v.keep).filter(gameExists)),
  };
}

export function serializeCart(cart: Cart, now: number): string {
  return JSON.stringify({
    v: 1,
    savedAt: now,
    picked: [...cart.picked],
    chosen: [...cart.chosen],
    auto: [...cart.auto],
    keep: [...cart.keep],
  });
}

/** The cart for the event: this device's, else the one an older page kept for the visit only. */
export function loadCart(
  eventId: string,
  clipExists: (id: string) => boolean,
  gameExists: (id: string) => boolean,
  now = Date.now(),
): Cart {
  try {
    const kept = localStorage.getItem(cartKey(eventId));
    if (kept) return parseCart(kept, now, clipExists, gameExists);
    return parseCart(sessionStorage.getItem(cartKey(eventId)), now, clipExists, gameExists);
  } catch {
    return emptyCart();
  }
}

export function saveCart(eventId: string, cart: Cart, now = Date.now()): void {
  try {
    if (cart.picked.size === 0) localStorage.removeItem(cartKey(eventId));
    else localStorage.setItem(cartKey(eventId), serializeCart(cart, now));
    sessionStorage.removeItem(cartKey(eventId));
  } catch {
    // Private browsing or full storage: the cart lives on in the page.
  }
}
