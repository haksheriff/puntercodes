import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTweetsForHandle } from '../server/scraper.js';

const env = process.env;
const originalFetch = globalThis.fetch;
const store = {
  getSetting: async (name, fallback) => name === 'twitterapi_io_key' ? 'stored' : fallback
};
afterEach(() => {
  process.env = env;
  globalThis.fetch = originalFetch;
});

test('server opt-in uses a separate key and records the actual timeline source', async () => {
  process.env = { BLIPBIRD_API_KEY: ' new ' };
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.blipbird.com/twitter/user/last_tweets?userName=example');
    assert.equal(options.headers['X-API-Key'], 'new');
    assert.equal(options.redirect, 'error');
    return Response.json({
      data: { tweets: [{
        id: '1', author: { name: 'Example' },
        extendedEntities: { media: [{ media_url_https: 'photo' }] }
      }] },
      has_next_page: true, next_cursor: 'next'
    });
  };
  const result = await fetchTweetsForHandle(store, 'example');
  assert.equal(result.source, 'blipbird');
  assert.equal(calls, 1);
  assert.deepEqual(result.tweets[0].mediaUrls, ['photo']);
  assert.equal(result.profile.displayName, 'Example');
});

test('a blank opt-in keeps the stored legacy credential on the old host', async () => {
  process.env = { BLIPBIRD_API_KEY: ' ', TWITTERAPI_IO_KEY: 'env' };
  globalThis.fetch = async (url, options) => {
    assert.equal(new URL(url).host, 'api.twitterapi.io');
    assert.equal(options.headers['X-API-Key'], 'stored');
    return Response.json({ tweets: [] });
  };
  assert.equal((await fetchTweetsForHandle(store, 'example')).source, 'twitterapi.io');
});

test('an error envelope falls through to SocialData without trying the retired key', async () => {
  process.env = { BLIPBIRD_API_KEY: 'new', SOCIALDATA_API_KEY: 'social' };
  const hosts = [];
  globalThis.fetch = async (url) => {
    hosts.push(new URL(url).host);
    if (hosts.length === 1) return Response.json({ status: 'error', data: { tweets: [] } });
    if (hosts.length === 2) return Response.json({ id_str: '123' });
    return Response.json({ tweets: [] });
  };
  const result = await fetchTweetsForHandle(store, 'example');
  assert.equal(result.source.toLowerCase(), 'socialdata');
  assert.deepEqual(hosts, ['api.blipbird.com', 'api.socialdata.tools', 'api.socialdata.tools']);
});
