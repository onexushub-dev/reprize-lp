// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { appLinkHref, clipTotal, loadAppLinks, withAppLinks, withClips } from './app-links.ts';
import type { GalleryGame } from './events.ts';

const game = (id: string): GalleryGame => ({ id, slug: id, name: id, round: null, court: null, teams: [], price_game_cents: null, position: 0 });
const cfg = { rest: 'https://db.test/rest/v1', key: 'k' };

test('the app link goes to the other host', () => {
  assert.equal(appLinkHref('abc', 'reprizeapp.com'), 'https://www.reprizeapp.com/v/abc');
  assert.equal(appLinkHref('abc', 'www.reprizeapp.com'), 'https://reprizeapp.com/v/abc');
});

test('withAppLinks sets codes and leaves the other games without one', () => {
  const out = withAppLinks([game('a'), game('b')], new Map([['a', 'CODE']]));
  assert.equal(out[0].app_code, 'CODE');
  assert.equal(out[1].app_code, undefined);
});

test('loadAppLinks: a rejected fetch or a 404 gives an empty map', async () => {
  assert.equal((await loadAppLinks('e1', { ...cfg, fetch: async () => { throw new Error('offline'); } })).size, 0);
  assert.equal((await loadAppLinks('e1', { ...cfg, fetch: async () => new Response('{}', { status: 404 }) })).size, 0);
});

test('loadAppLinks: rows become a map, posting the event', async () => {
  let seen: { url: string; body: string } | undefined;
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    seen = { url: String(url), body: String(init?.body) };
    return new Response(JSON.stringify([{ game_id: 'a', code: 'X1' }, { game_id: 'b', code: 'X2' }, { game_id: 'c', code: null }]), { status: 200 });
  };
  const map = await loadAppLinks('e1', { ...cfg, fetch: fetchImpl });
  assert.deepEqual([...map], [['a', 'X1'], ['b', 'X2']]);
  assert.equal(seen?.url, 'https://db.test/rest/v1/rpc/event_app_links');
  assert.equal(seen?.body, JSON.stringify({ p_event: 'e1' }));
});

test('loadAppLinks: a call that hangs is aborted and gives an empty map', async () => {
  const hangs = (_url: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
  const map = await loadAppLinks('e1', { ...cfg, fetch: hangs, timeoutMs: 50 });
  assert.equal(map.size, 0);
});

test('withClips and clipTotal ignore link-only recordings', () => {
  const rows = [
    { ...game('a'), clips: [{}, {}] },
    { ...game('b'), app_code: 'CODE', clips: [] },
    { ...game('c'), clips: [{}] },
  ];
  assert.deepEqual(withClips(rows).map((g) => g.id), ['a', 'c']);
  assert.equal(clipTotal(rows), 3);
  assert.equal(clipTotal([]), 0);
});
