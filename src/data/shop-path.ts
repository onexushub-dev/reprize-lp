/**
 * The pages where a visitor buys or gets back clips (the events, an order, my clips). There the header names "Meus
 * clipes" on phones and the app's download moves into the menu (design: docs/superpowers/specs/2026-12-05-event-page-mobile-design.md).
 */
export const isShopPath = (pathname: string): boolean => /^(?:\/en)?\/(?:eventos|orders|my-clips)(?:\/|$)/.test(pathname);
