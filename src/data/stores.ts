/**
 * Store listings of the app. Both are the storefront-neutral links (they open the listing in the visitor's own country),
 * so the buttons work without any environment variable; PUBLIC_APP_STORE_URL and PUBLIC_PLAY_STORE_URL still override them.
 */
// import.meta.env is absent when the unit tests run under plain node.
const env: Record<string, string | undefined> = import.meta.env ?? {};
export const APP_STORE_URL: string = env.PUBLIC_APP_STORE_URL || 'https://apps.apple.com/app/id6833159162';
export const PLAY_STORE_URL: string =
  env.PUBLIC_PLAY_STORE_URL || 'https://play.google.com/store/apps/details?id=app.reprize.mobile';

/** The Play listing carrying a share code in the install referrer; the app reads `share=<code>` at its first open. */
export function playStoreUrlFor(code: string, base: string = PLAY_STORE_URL): string {
  return `${base}${base.includes('?') ? '&' : '?'}referrer=${encodeURIComponent(`share=${code}`)}`;
}
