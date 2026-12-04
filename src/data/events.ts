/**
 * A championship's gallery (Reprize Studio, web side): reprizeapp.com/events/<slug>. Read from the Supabase tables the
 * Studio writes (app repo: supabase/migrations/20261203200000_events.sql) with the publishable key: the database only
 * lets it see published championships, games and clips, and never the original file.
 *
 * Settings (Vercel, per environment; see .env.example):
 * - GALLERY_REST_BASE: the project's REST base (https://<ref>.supabase.co/rest/v1). Unset, it comes from SHARE_API_BASE
 *   (same project), else the development project.
 * - GALLERY_API_KEY: its publishable key. Unset, SHARE_API_KEY, else the development one.
 * - GALLERY_MEDIA_BASE: where the public bucket (covers and watermarked previews) is served, such as
 *   https://media.reprizeapp.com. Required for pictures to show.
 */
import type { Prices, PricedGame, Tier } from './pricing';

const DEVELOPMENT = {
  rest: 'https://wkscydgikynfpfltpmht.supabase.co/rest/v1',
  key: 'sb_publishable_VU8AnV3M3N15GhXpT-ML6w_Q38uuhqB',
};

function backend(): { rest: string; key: string } {
  const env = import.meta.env;
  const rest = env.GALLERY_REST_BASE || (env.SHARE_API_BASE ? String(env.SHARE_API_BASE).replace(/\/functions\/v1\/?$/, '/rest/v1') : DEVELOPMENT.rest);
  const key = env.GALLERY_API_KEY || env.SHARE_API_KEY || DEVELOPMENT.key;
  return { rest, key };
}

export function mediaUrl(key: string | null | undefined): string | null {
  const base = import.meta.env.GALLERY_MEDIA_BASE;
  if (!key || !base) return null;
  return `${String(base).replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export type GalleryEvent = {
  id: string;
  slug: string;
  name: string;
  sport: 'basquete' | 'beachTennis' | 'tenis';
  starts_on: string | null;
  ends_on: string | null;
  venue: string | null;
  city: string | null;
  cover_key: string | null;
  state: 'published' | 'closed';
  price_clip_cents: number | null;
  price_game_cents: number | null;
  discount_tiers: Tier[] | null;
  indexable: boolean;
  sales_end_at: string | null;
};
export type GalleryGame = {
  id: string;
  slug: string;
  name: string;
  round: string | null;
  court: string | null;
  teams: string[];
  price_game_cents: number | null;
  position: number;
};
export type GalleryClip = {
  id: string;
  game_id: string;
  position: number;
  name: string | null;
  duration_ms: number | null;
  format: string;
  cover_key: string | null;
  preview_key: string | null;
};
export type GalleryAthlete = { id: string; name: string; team: string | null; instagram: string | null };
type Tag = { athlete_id: string; clip_id: string | null; game_id: string | null };

export type Gallery = {
  event: GalleryEvent;
  games: (GalleryGame & { clips: (GalleryClip & { athletes: string[] })[] })[];
  athletes: GalleryAthlete[];
  /** Still selling: published and before the end of sales. */
  selling: boolean;
};

export type LoadResult = { state: 'ok'; gallery: Gallery } | { state: 'not_found' | 'error' };

async function get<T>(path: string): Promise<T> {
  const { rest, key } = backend();
  const response = await fetch(`${rest}/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

export async function loadGallery(slug: string): Promise<LoadResult> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return { state: 'not_found' };
  try {
    const events = await get<GalleryEvent[]>(
      `events?slug=eq.${slug}&select=id,slug,name,sport,starts_on,ends_on,venue,city,cover_key,state,price_clip_cents,price_game_cents,discount_tiers,indexable,sales_end_at`,
    );
    const event = events[0];
    if (!event) return { state: 'not_found' };
    const [games, clips, athletes] = await Promise.all([
      get<GalleryGame[]>(
        `event_games?event_id=eq.${event.id}&select=id,slug,name,round,court,teams,price_game_cents,position&order=position,name`,
      ),
      get<GalleryClip[]>(
        `event_clips?event_id=eq.${event.id}&select=id,game_id,position,name,duration_ms,format,cover_key,preview_key&order=position`,
      ),
      get<GalleryAthlete[]>(`event_athletes?event_id=eq.${event.id}&select=id,name,team,instagram&order=name`),
    ]);
    const tags = athletes.length
      ? await get<Tag[]>(`clip_tags?athlete_id=in.(${athletes.map((a) => a.id).join(',')})&select=athlete_id,clip_id,game_id`)
      : [];
    const names = new Map(athletes.map((a) => [a.id, a.name]));
    const onGame = new Map<string, string[]>();
    const onClip = new Map<string, string[]>();
    for (const t of tags) {
      const name = names.get(t.athlete_id);
      if (!name) continue;
      if (t.game_id) onGame.set(t.game_id, [...(onGame.get(t.game_id) ?? []), name]);
      if (t.clip_id) onClip.set(t.clip_id, [...(onClip.get(t.clip_id) ?? []), name]);
    }
    const shown = games
      .map((g) => ({
        ...g,
        clips: clips
          .filter((c) => c.game_id === g.id)
          .map((c) => ({ ...c, athletes: [...new Set([...(onClip.get(c.id) ?? []), ...(onGame.get(g.id) ?? [])])] })),
      }))
      .filter((g) => g.clips.length > 0);
    const selling =
      event.state === 'published' && (!event.sales_end_at || Date.parse(event.sales_end_at) > Date.now()) && !!event.price_clip_cents;
    return { state: 'ok', gallery: { event, games: shown, athletes, selling } };
  } catch {
    return { state: 'error' };
  }
}

export function pricesOf(gallery: Gallery): { prices: Prices; games: PricedGame[] } {
  return {
    prices: {
      clipCents: gallery.event.price_clip_cents ?? 0,
      gameCents: gallery.event.price_game_cents,
      tiers: gallery.event.discount_tiers ?? [],
    },
    games: gallery.games.map((g) => ({ id: g.id, clips: g.clips.map((c) => c.id), gameCents: g.price_game_cents })),
  };
}

export type SearchHit = { clip_id: string; game_id: string; score: number; athletes: string[] };

/** Clips by an athlete's name (accents and typos forgiven), team, @instagram or clip name (database function). */
export async function searchClips(eventId: string, query: string): Promise<SearchHit[] | null> {
  const { rest, key } = backend();
  try {
    const response = await fetch(`${rest}/rpc/search_event_clips`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_event: eventId, p_query: query, p_limit: 60 }),
    });
    if (!response.ok) return null;
    return (await response.json()) as SearchHit[];
  } catch {
    return null;
  }
}
