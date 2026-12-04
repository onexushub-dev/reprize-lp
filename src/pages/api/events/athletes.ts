import type { APIRoute } from 'astro';

import { searchAthletes } from '../../../data/events';

// The events home's search asks here as the visitor types: /api/events/athletes?q=<name>. Answers the athletes of
// published events whose name looks like it, with the event and their clip count. Cached a minute at the edge.
export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
  if (q.length < 3) return Response.json({ hits: [] });
  const hits = await searchAthletes(q);
  if (hits === null) return new Response(JSON.stringify({ error: 'failed' }), { status: 502 });
  return Response.json({ hits: hits.filter((h) => h.clips > 0) }, { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } });
};
