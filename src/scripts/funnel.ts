/**
 * The purchase funnel, sent to Vercel Analytics as custom events (counted on the Pro plan). Never personal data:
 * no names, searches, emails or order codes, only the event's slug.
 *
 * It calls the queue that the <Analytics /> component of base-layout.astro sets up (`window.va`), which is what
 * `track` from @vercel/analytics does, so this file imports nothing and node --test can load the scripts that use it.
 */
export type FunnelEvent =
  | 'search_found'
  | 'search_empty'
  | 'clip_open'
  | 'cart_add'
  | 'whole_game_add'
  | 'game_completed'
  | 'review_open'
  | 'checkout_open'
  | 'checkout_sent'
  | 'order_paid'
  | 'clip_saved';

type Va = (event: 'event', payload: { name: string; data?: Record<string, string | number | boolean> }) => void;

export function track(name: FunnelEvent, data: Record<string, string | number | boolean> = {}): void {
  try {
    const va = (globalThis as { va?: Va }).va;
    va?.('event', { name, data });
  } catch {
    // Analytics blocked or not loaded: the page goes on.
  }
}
