/**
 * A championship's gallery (Reprize Studio, web side): reprizeapp.com/eventos/<slug>. Read from the Supabase tables the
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
import { loadAppLinks, withAppLinks } from './app-links.ts';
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
  description: string | null;
  organizer: Organizer | null;
};
export const sportLabel: Record<GalleryEvent['sport'], string> = { basquete: 'Basquete', beachTennis: 'Beach tennis', tenis: 'Tênis' };

/** Who runs the event and where to find them, as typed in the Studio (all optional). */
/** `logo` is the key of the organization's round picture in the public bucket (set in the Studio). */
export type Organizer = Partial<Record<'name' | 'logo' | 'instagram' | 'whatsapp' | 'facebook' | 'site' | 'tiktok' | 'youtube' | 'email', string>>;

/** The organizer's contacts as links, in a fixed order; what cannot become a link is left out. */
export function organizerLinks(o: Organizer | null): { key: string; label: string; href: string }[] {
  if (!o) return [];
  const handle = (v: string) => v.trim().replace(/^@/, '').replace(/^https?:\/\/[^/]+\//, '').replace(/\/$/, '');
  const web = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, '')}`);
  const out: { key: string; label: string; href: string }[] = [];
  if (o.instagram) out.push({ key: 'instagram', label: `@${handle(o.instagram)}`, href: `https://instagram.com/${handle(o.instagram)}` });
  if (o.whatsapp) {
    const digits = o.whatsapp.replace(/\D/g, '');
    if (digits.length >= 10) {
      out.push({ key: 'whatsapp', label: o.whatsapp.trim(), href: `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}` });
    }
  }
  if (o.site) out.push({ key: 'site', label: o.site.trim().replace(/^https?:\/\//i, '').replace(/\/$/, ''), href: web(o.site.trim()) });
  if (o.facebook) out.push({ key: 'facebook', label: 'Facebook', href: web(o.facebook.trim().includes('.') ? o.facebook.trim() : `facebook.com/${handle(o.facebook)}`) });
  if (o.tiktok) out.push({ key: 'tiktok', label: 'TikTok', href: `https://www.tiktok.com/@${handle(o.tiktok).replace(/^@/, '')}` });
  if (o.youtube) out.push({ key: 'youtube', label: 'YouTube', href: o.youtube.trim().includes('.') ? web(o.youtube.trim()) : `https://youtube.com/@${handle(o.youtube)}` });
  if (o.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email.trim())) out.push({ key: 'email', label: o.email.trim(), href: `mailto:${o.email.trim()}` });
  return out;
}

export type GalleryGame = {
  id: string;
  slug: string;
  name: string;
  round: string | null;
  court: string | null;
  teams: string[];
  price_game_cents: number | null;
  position: number;
  /** Another camera of a game (filmed by a second phone): its clips are shown in that game. */
  joined_to?: string | null;
  /** Which files of its clips the site offers: both, only the original, or only the Modo Foco one. Set in the Studio. */
  formats?: 'both' | 'original' | 'focus';
  /** Code of the recording's link into the app (/v/<code>); only for a recording with a live link. */
  app_code?: string;
};
/** A clip in the event's index: enough to order, count and price it (light: every clip of the event is listed). */
export type GalleryClip = {
  id: string;
  game_id: string;
  position: number;
  duration_ms: number | null;
  format: string;
  /** When the play happened: a game's cameras are shown in this order. */
  taken_at?: string | null;
  /** What this clip is sold as, over its game's choice (null: as the game). */
  formats?: 'both' | 'original' | 'focus' | null;
};

/**
 * A game filmed by several phones is one game on the site: the clips of the games joined to it (its other cameras)
 * join its own, in the order the plays happened (clips without a time keep their order, after the timed ones).
 */
export function foldCameras(games: GalleryGame[], clips: GalleryClip[]): (GalleryGame & { clips: GalleryClip[] })[] {
  const ids = new Set(games.map((g) => g.id));
  const mainOf = (g: GalleryGame) => (g.joined_to && ids.has(g.joined_to) ? g.joined_to : g.id);
  const byId = new Map(games.map((g) => [g.id, g]));
  const own = new Map<string, GalleryClip[]>();
  for (const c of clips) {
    const g = byId.get(c.game_id);
    if (!g) continue;
    const main = mainOf(g);
    const list = own.get(main) ?? [];
    list.push({ ...c, game_id: main });
    own.set(main, list);
  }
  return games
    .filter((g) => mainOf(g) === g.id)
    .map((g) => {
      const list = own.get(g.id) ?? [];
      const cameras = games.some((o) => o.joined_to === g.id);
      if (cameras) {
        const at = (c: GalleryClip) => (c.taken_at ? Date.parse(c.taken_at) : NaN);
        list.sort((a, b) => {
          const x = at(a), y = at(b);
          if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) === Number.isNaN(y) ? 0 : Number.isNaN(x) ? 1 : -1;
          return x - y;
        });
      }
      return { ...g, clips: list };
    });
}
/** What a clip's card and player show, read a page at a time as the visitor scrolls (media addresses, ready to use). */
export type ClipMedia = { id: string; cover: string | null; preview: string | null; previewOriginal: string | null };

export type Gallery = {
  event: GalleryEvent;
  games: (GalleryGame & { clips: GalleryClip[] })[];
  /** The first page of clips' pictures and previews; the rest come from /api/events/clips. */
  media: ClipMedia[];
  /** Still selling: published and before the end of sales. */
  selling: boolean;
};

/** Clips shown at first and then per page, as the visitor scrolls. */
export const CLIP_PAGE = 32;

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
      `events?slug=eq.${slug}&select=id,slug,name,sport,starts_on,ends_on,venue,city,cover_key,state,price_clip_cents,price_game_cents,discount_tiers,indexable,sales_end_at,description,organizer`,
    );
    const event = events[0];
    if (!event) return { state: 'not_found' };
    // Every game and the light index of every clip (ids, order, length): the cart prices whole games, and the search and
    // the rounds filter work on all of them. Pictures and previews come a page at a time.
    // joined_to and taken_at (a game's cameras) may not be in the database yet: read without them then.
    const gameCols = 'id,slug,name,round,court,teams,price_game_cents,position';
    const clipCols = 'id,game_id,position,duration_ms,format';
    const [games, clips] = await Promise.all([
      get<GalleryGame[]>(`event_games?event_id=eq.${event.id}&select=${gameCols},joined_to,formats&order=position,name`)
        .catch(() => get<GalleryGame[]>(`event_games?event_id=eq.${event.id}&select=${gameCols},joined_to&order=position,name`))
        .catch(() => get<GalleryGame[]>(`event_games?event_id=eq.${event.id}&select=${gameCols}&order=position,name`)),
      get<GalleryClip[]>(`event_clips?event_id=eq.${event.id}&select=${clipCols},taken_at,formats&order=position`)
        .catch(() => get<GalleryClip[]>(`event_clips?event_id=eq.${event.id}&select=${clipCols},taken_at&order=position`))
        .catch(() => get<GalleryClip[]>(`event_clips?event_id=eq.${event.id}&select=${clipCols}&order=position`)),
    ]);
    const links = await loadAppLinks(event.id, backend());
    // A recording with an app link stays listed without clips; the clip-based paths below read only rows with clips.
    const shown = withAppLinks(foldCameras(games, clips), links).filter((g) => g.clips.length > 0 || g.app_code);
    const first = shown.flatMap((g) => g.clips.map((c) => c.id)).slice(0, CLIP_PAGE);
    const media = (await clipMedia(event.id, first)) ?? [];
    const selling =
      event.state === 'published' && (!event.sales_end_at || Date.parse(event.sales_end_at) > Date.now()) && !!event.price_clip_cents;
    return { state: 'ok', gallery: { event, games: shown, media, selling } };
  } catch {
    return { state: 'error' };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID.test(v);

/** Pictures and previews of some clips of an event (published ones only: the database decides). */
export async function clipMedia(eventId: string, ids: string[]): Promise<ClipMedia[] | null> {
  if (!isUuid(eventId)) return null;
  const wanted = ids.filter(isUuid).slice(0, 64);
  if (wanted.length === 0) return [];
  type Row = { id: string; cover_key: string | null; preview_key: string | null; preview_original_key?: string | null };
  const path = (cols: string) => `event_clips?event_id=eq.${eventId}&id=in.(${wanted.join(',')})&select=${cols}`;
  try {
    // The original framing's preview (column added 2026-12-04); before the database has it, a clip has only one.
    const rows = await get<Row[]>(path('id,cover_key,preview_key,preview_original_key')).catch(() =>
      get<Row[]>(path('id,cover_key,preview_key')),
    );
    return rows.map((r) => ({
      id: r.id,
      cover: mediaUrl(r.cover_key),
      preview: mediaUrl(r.preview_key),
      previewOriginal: mediaUrl(r.preview_original_key),
    }));
  } catch {
    return null;
  }
}

/** An event on the events home (reprizeapp.com/eventos): what its card needs. */
export type EventCard = Pick<
  GalleryEvent,
  'id' | 'slug' | 'name' | 'sport' | 'starts_on' | 'ends_on' | 'venue' | 'city' | 'cover_key' | 'state' | 'price_clip_cents' | 'organizer'
> & { uf: string | null; clips: number; phase: 'live' | 'soon' | 'past' };

export type EventFilters = { q: string; sport: string; uf: string; when: string };
export const EVENT_PAGE = 24;
const SPORTS = ['basquete', 'beachTennis', 'tenis'];
const WHENS = ['proximos', '7', '30', 'antigos'];

/** Filters from an address's query string, with anything unknown dropped. */
export function eventFilters(params: URLSearchParams): EventFilters {
  const sport = params.get('esporte') ?? '';
  const uf = (params.get('uf') ?? '').toUpperCase();
  const when = params.get('data') ?? '';
  return {
    q: (params.get('q') ?? '').trim().slice(0, 60),
    sport: SPORTS.includes(sport) ? sport : '',
    uf: /^[A-Z]{2}$/.test(uf) ? uf : '',
    when: WHENS.includes(when) ? when : '',
  };
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * A page of published events with these filters (on now first, then the coming ones, then the past ones) and how many
 * there are in all. Read with the database function list_events; while the database does not have it yet, from the
 * whole list, filtered here.
 */
export async function listEvents(
  f: EventFilters,
  offset = 0,
  limit = EVENT_PAGE,
): Promise<{ items: EventCard[]; total: number } | null> {
  const { rest, key } = backend();
  try {
    const response = await fetch(`${rest}/rpc/list_events`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_query: f.q,
        p_sport: f.sport || null,
        p_uf: f.uf || null,
        p_when: f.when || null,
        p_offset: offset,
        p_limit: limit,
      }),
    });
    if (response.ok) {
      const rows = (await response.json()) as (EventCard & { total: number })[];
      return { items: rows.map(({ total: _, ...e }) => e), total: Number(rows[0]?.total ?? 0) };
    }
  } catch {}
  const all = await loadEvents();
  if (!all) return null;
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const ago = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
  const rank = { live: 0, soon: 1, past: 2 } as const;
  const hits = all
    .filter((e) => {
      const hay = fold([e.name, e.venue, e.city, e.uf, e.organizer?.name, sportLabel[e.sport]].filter(Boolean).join(' '));
      const last = e.ends_on ?? e.starts_on ?? '';
      return (
        (!f.sport || e.sport === f.sport) &&
        (!f.uf || e.uf === f.uf) &&
        words.every((w) => hay.includes(w)) &&
        (!f.when ||
          (f.when === 'proximos' && e.phase === 'soon') ||
          ((f.when === '7' || f.when === '30') && e.phase !== 'soon' && last >= ago(Number(f.when))) ||
          (f.when === 'antigos' && e.phase === 'past' && last < ago(30)))
      );
    })
    .sort((a, b) => {
      const r = rank[a.phase] - rank[b.phase];
      if (r) return r;
      const d = (a.starts_on ?? '').localeCompare(b.starts_on ?? '');
      return a.phase === 'soon' ? d : -d;
    });
  return { items: hits.slice(offset, offset + limit), total: hits.length };
}

/** Published events, newest first, with their clip counts and where they stand today (Brazil's date). */
export async function loadEvents(): Promise<EventCard[] | null> {
  try {
    // The clip counts come from a database function (the REST API cannot count a table the site only has column
    // grants on). Without them the cards just leave the count out.
    const [rows, counts] = await Promise.all([
      get<Omit<EventCard, 'clips' | 'phase'>[]>(
        'events?select=id,slug,name,sport,starts_on,ends_on,venue,city,uf,cover_key,state,price_clip_cents,organizer' +
          '&order=starts_on.desc.nullslast&limit=200',
      ),
      get<{ event_id: string; clips: number }[]>('rpc/event_clip_counts').catch(() => []),
    ]);
    const clipsOf = new Map(counts.map((c) => [c.event_id, c.clips]));
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    return rows.map((e) => ({
      ...e,
      clips: clipsOf.get(e.id) ?? 0,
      phase: e.starts_on && e.starts_on > today ? 'soon' : e.starts_on && (e.ends_on ?? e.starts_on) >= today ? 'live' : 'past',
    }));
  } catch {
    return null;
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
      body: JSON.stringify({ p_event: eventId, p_query: query, p_limit: 200 }),
    });
    if (!response.ok) return null;
    return (await response.json()) as SearchHit[];
  } catch {
    return null;
  }
}

export type AthleteHit = {
  event_id: string;
  event_slug: string;
  event_name: string;
  starts_on: string | null;
  athlete_id: string;
  athlete: string;
  clips: number;
  score: number;
};

/** An athlete's name across every published event (database function search_athletes), best first. */
export async function searchAthletes(query: string): Promise<AthleteHit[] | null> {
  const { rest, key } = backend();
  try {
    const response = await fetch(`${rest}/rpc/search_athletes`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_query: query, p_limit: 12 }),
    });
    if (!response.ok) return null;
    return (await response.json()) as AthleteHit[];
  } catch {
    return null;
  }
}

/**
 * Where the Edge Functions (checkout and order) live, with the publishable key. Same precedence as backend(), so the
 * base and the key always come from the same project: GALLERY_FUNCTIONS_BASE, else GALLERY_REST_BASE with /rest/v1
 * turned into /functions/v1, else SHARE_API_BASE, else the development project.
 */
export function functionsBase(): { base: string; key: string } {
  const env = import.meta.env;
  const { key } = backend();
  const base =
    env.GALLERY_FUNCTIONS_BASE ||
    (env.GALLERY_REST_BASE ? String(env.GALLERY_REST_BASE).replace(/\/rest\/v1\/?$/, '/functions/v1') : '') ||
    env.SHARE_API_BASE ||
    DEVELOPMENT.rest.replace(/\/rest\/v1$/, '/functions/v1');
  return { base: String(base).replace(/\/$/, ''), key };
}

export type FunctionAnswer = { status: number; body: unknown };

async function callFunction(name: string, payload: unknown): Promise<FunctionAnswer> {
  const { base, key } = functionsBase();
  try {
    const response = await fetch(`${base}/${name}`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      // A function that does not answer in time counts as the server's error.
      signal: AbortSignal.timeout(15_000),
    });
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { status: 502, body: { error: 'server' } };
    }
    return { status: response.status, body };
  } catch {
    return { status: 502, body: { error: 'server' } };
  }
}

/** Opens a checkout session for the cart (function `event-checkout`): its status and JSON as they are. */
export function createCheckout(body: unknown): Promise<FunctionAnswer> {
  return callFunction('event-checkout', body);
}

/** An order's state by its code (function `order`). The code is never logged. */
export function loadOrder(code: string): Promise<FunctionAnswer> {
  return callFunction('order', { code });
}

/**
 * The `order` function answers each paid file's cover as a bucket key; the site turns it into a URL here, on the
 * server (GALLERY_MEDIA_BASE is server-only). Any other answer, or an unexpected shape, is returned as is.
 */
export function withCovers(body: unknown, toUrl: (key: string | null | undefined) => string | null = mediaUrl): unknown {
  const paid = body as { state?: unknown; items?: unknown } | null;
  if (!paid || typeof paid !== 'object' || paid.state !== 'paid' || !Array.isArray(paid.items)) return body;
  return {
    ...paid,
    items: paid.items.map((item: { files?: unknown }) =>
      item && typeof item === 'object' && Array.isArray(item.files)
        ? {
            ...item,
            files: item.files.map((file: { cover?: unknown }) =>
              file && typeof file === 'object' ? { ...file, cover: toUrl(typeof file.cover === 'string' ? file.cover : null) } : file,
            ),
          }
        : item,
    ),
  };
}
