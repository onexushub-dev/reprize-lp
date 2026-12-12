import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactAnalyticsEvent, redactShareUrl } from './analytics-redact.ts';

const CODE = 'AbCdEfGhIjKlMnOpQrStUv';

test('a share code is replaced in paths, localized paths and full URLs, keeping the query out of the code', () => {
  assert.equal(redactShareUrl(`/v/${CODE}`), '/v/[code]');
  assert.equal(redactShareUrl(`/en/v/${CODE}`), '/en/v/[code]');
  assert.equal(redactShareUrl(`https://reprize.app/v/${CODE}?r=ok#x`), 'https://reprize.app/v/[code]?r=ok#x');
});

test('other pages are untouched', () => {
  assert.equal(redactShareUrl('/'), '/');
  assert.equal(redactShareUrl('/en/download'), '/en/download');
  assert.equal(redactShareUrl('/eventos/final'), '/eventos/final');
});

test('an analytics event keeps its type and gets the redacted url', () => {
  assert.deepEqual(redactAnalyticsEvent({ type: 'pageview', url: `/v/${CODE}` }), { type: 'pageview', url: '/v/[code]' });
  const other = { type: 'pageview', url: '/' };
  assert.equal(redactAnalyticsEvent(other), other);
});
