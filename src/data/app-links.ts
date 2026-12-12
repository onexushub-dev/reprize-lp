/** Which recordings of an event have a link into the app (database function event_app_links). Never breaks a page. */
import type { GalleryGame } from './events.ts';

type Options = { rest: string; key: string; fetch?: typeof fetch; timeoutMs?: number };

/** game id -> code. Any failure (network, function not deployed yet) gives an empty map. Codes are never logged. */
export async function loadAppLinks(eventId: string, options: Options): Promise<Map<string, string>> {
  try {
    const { rest, key } = options;
    const response = await (options.fetch ?? fetch)(`${rest}/rpc/event_app_links`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_event: eventId }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 4000),
    });
    if (!response.ok) return new Map();
    const rows = (await response.json()) as { game_id?: string; code?: string | null }[];
    const links = new Map<string, string>();
    if (Array.isArray(rows)) for (const r of rows) if (r?.game_id && r.code) links.set(r.game_id, r.code);
    return links;
  } catch {
    return new Map();
  }
}

export function withAppLinks<G extends GalleryGame>(games: G[], links: Map<string, string>): G[] {
  return games.map((g) => (links.has(g.id) ? { ...g, app_code: links.get(g.id) } : g));
}

/** iOS does not open the app from a link to the page's own domain: the link goes to the other host (www. <-> bare). */
export function appLinkHref(code: string, pageHost: string): string {
  const host = /^www\./i.test(pageHost) ? 'reprizeapp.com' : 'www.reprizeapp.com';
  return `https://${host}/v/${encodeURIComponent(code)}`;
}

/** The recordings that have clips to sell: a recording kept only for its app link is not a game for sale. */
export function withClips<G extends GalleryGame & { clips: unknown[] }>(games: G[]): G[] {
  return games.filter((g) => g.clips.length > 0);
}

export function clipTotal(games: { clips: unknown[] }[]): number {
  return games.reduce((n, g) => n + g.clips.length, 0);
}
