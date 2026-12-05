import type { APIRoute } from 'astro';

import { loadOrder, withCovers } from '../../../data/events';

// The order page asks here for an order's state: GET /api/orders/<code>. The `order` function validates the code;
// it is passed through as is and never logged. Never cached, and never sent on as a referrer.
export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const answer = await loadOrder(params.code ?? '');
  // Cover keys become URLs here: the media base is a server setting.
  return Response.json(withCovers(answer.body), {
    status: answer.status,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
};
