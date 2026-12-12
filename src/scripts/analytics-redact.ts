// A shared link's address (/v/<code>, /en/v/<code>) holds the link's code, a credential: it must never reach analytics.
const SHARE_PATH = /(\/v\/)[^/?#]+/;

/** The URL (or path) with the code of a shared-link page replaced by `[code]`; anything else is returned as it is. */
export function redactShareUrl(url: string): string {
  return url.replace(SHARE_PATH, '$1[code]');
}

/** Vercel Analytics `beforeSend`: every event's url loses the share code. */
export function redactAnalyticsEvent<T extends { url: string }>(event: T): T {
  const url = redactShareUrl(event.url);
  return url === event.url ? event : { ...event, url };
}
