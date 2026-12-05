import type { APIRoute } from 'astro';

import { EVENT_PAGE, eventFilters, listEvents, mediaUrl } from '../../../data/events';

// The events home asks here for a page of events, with the filters in the address (q, esporte, uf, data) and from=<n>:
// /api/events/list?q=…&from=24. Answers the events (with their media addresses) and the total. Cached a minute.
export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const from = Math.max(0, Math.min(5000, Number(url.searchParams.get('from')) || 0));
  const page = await listEvents(eventFilters(url.searchParams), from, EVENT_PAGE);
  if (page === null) return new Response(JSON.stringify({ error: 'failed' }), { status: 502 });
  const items = page.items.map((e) => ({ ...e, cover: mediaUrl(e.cover_key), logo: mediaUrl(e.organizer?.logo) }));
  return Response.json({ items, total: page.total }, { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } });
};
