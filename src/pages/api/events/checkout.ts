import type { APIRoute } from 'astro';

import { createCheckout } from '../../../data/events';

// The cart asks here to pay: POST { event, clips, expectedCents }. Forwards to the `event-checkout` function and
// answers its status and JSON as they are ({ clientSecret, code } or { error, ... }). Never cached.
export const prerender = false;

const MAX_BODY = 16 * 1024;
const HEADERS = { 'Cache-Control': 'no-store' };

export const POST: APIRoute = async ({ request }) => {
  const text = await request.text();
  if (text.length > MAX_BODY) return Response.json({ error: 'too_large' }, { status: 413, headers: HEADERS });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
  }
  const answer = await createCheckout(body);
  return Response.json(answer.body, { status: answer.status, headers: HEADERS });
};
