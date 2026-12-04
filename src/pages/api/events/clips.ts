import type { APIRoute } from 'astro';

import { clipMedia, isUuid } from '../../../data/events';

// The event page asks here for the next clips as the visitor scrolls: /api/events/clips?event=<id>&ids=<id>,<id>…
// (at most 64). Answers each clip's cover and previews. Cached a minute at the edge.
export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const event = url.searchParams.get('event') ?? '';
  const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
  if (!isUuid(event) || ids.length === 0 || ids.length > 64 || !ids.every(isUuid)) {
    return new Response(JSON.stringify({ error: 'bad_request' }), { status: 400 });
  }
  const clips = await clipMedia(event, ids);
  if (clips === null) return new Response(JSON.stringify({ error: 'failed' }), { status: 502 });
  return Response.json({ clips }, { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } });
};
