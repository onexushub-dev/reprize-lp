import type { APIRoute } from 'astro';

import { searchClips } from '../../../data/events';

// The championship page's search box asks here as the athlete types: /api/events/search?event=<id>&q=<text>.
// Answers the matching clips, best first, by id only: the page shows no names (nobody's name is exposed), the tags only
// help find the clips. Cached a minute at the edge: the same names are searched over and over.
export const prerender = false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const GET: APIRoute = async ({ url }) => {
  const event = url.searchParams.get('event') ?? '';
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
  if (!UUID.test(event)) return new Response(JSON.stringify({ error: 'bad_event' }), { status: 400 });
  if (q.length < 2) return Response.json({ hits: [] });
  const hits = await searchClips(event, q);
  if (hits === null) return new Response(JSON.stringify({ error: 'failed' }), { status: 502 });
  return Response.json({ hits: hits.map((h) => ({ clip_id: h.clip_id, game_id: h.game_id })) }, { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } });
};
