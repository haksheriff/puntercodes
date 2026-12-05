import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.js';

function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slipradar-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const { app, db } = createApp(dbPath);
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((res) => {
            server.close(() => {
              db.close();
              fs.rmSync(tmpDir, { recursive: true, force: true });
              res();
            });
          })
      });
    });
  });
}

test('API full flow: 15 default punters, auth-gated favorites, ingest, copy tracking', async () => {
  const srv = await startTestServer();
  try {
    // 1. Initial dashboard includes all 15 default punters
    const dashRes = await fetch(`${srv.baseUrl}/api/dashboard?period=all`);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.user, null);
    assert.equal(dash.authConfig.authProvider, 'local');
    assert.equal(dash.punters.length, 15);
    assert.ok(dash.punters.some((p) => p.handle === 'yourfomoguy'));
    assert.ok(dash.punters.some((p) => p.handle === 'karoblaqx'));

    const targetPunter = dash.punters.find((p) => p.handle === 'mrbankstips');
    assert.ok(targetPunter);

    // 2. Logged-out user cannot select favourite punters
    const unauthFav = await fetch(`${srv.baseUrl}/api/punters/${targetPunter.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_favorite: true })
    });
    assert.equal(unauthFav.status, 401);

    // 3. Register a user and log in
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'daily_player',
        displayName: 'Daily Player',
        password: 'secret123'
      })
    });
    assert.equal(regRes.status, 201);
    const { token, user } = await regRes.json();
    assert.ok(token);
    assert.equal(user.username, 'daily_player');

    // 4. Logged-in user can select favourite punter
    const favRes = await fetch(`${srv.baseUrl}/api/punters/${targetPunter.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ is_favorite: true })
    });
    assert.equal(favRes.status, 200);
    const favBody = await favRes.json();
    assert.equal(favBody.punter.is_favorite, 1);

    // 5. Ingest tweets & verify booking code recognition filters out non-code tweet
    const ingestRes = await fetch(`${srv.baseUrl}/api/punters/${targetPunter.id}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tweetsText:
          'Good afternoon everyone!\n\n---\n\nSportyBet 9.25 Odds 🔥\nBooking code: SP88Z4KM'
      })
    });
    assert.equal(ingestRes.status, 200);
    const ingestBody = await ingestRes.json();
    assert.equal(ingestBody.stats.scannedCount, 2);
    assert.equal(ingestBody.stats.matchedTweetsCount, 1);
    assert.equal(ingestBody.stats.newCodesCount, 1);

    // 6. Default dashboard period defaults to 'today' and respects todayStart local midnight cutoff
    const defaultDashRes = await fetch(
      `${srv.baseUrl}/api/dashboard?favoritesOnly=true&punterId=${targetPunter.id}&todayStart=${encodeURIComponent(
        new Date(Date.now() - 30 * 60 * 1000).toISOString()
      )}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const defaultDash = await defaultDashRes.json();
    assert.equal(defaultDash.codes.length, 1);
    assert.equal(defaultDash.codes[0].code, 'SP88Z4KM');

    // Filter dashboard to this user's favourite punter and record copy
    const favDashRes = await fetch(
      `${srv.baseUrl}/api/dashboard?period=today&favoritesOnly=true&punterId=${targetPunter.id}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const favDash = await favDashRes.json();
    assert.equal(favDash.codes.length, 1);
    assert.equal(favDash.codes[0].code, 'SP88Z4KM');

    const copyRes = await fetch(`${srv.baseUrl}/api/codes/${favDash.codes[0].id}/copy`, {
      method: 'POST'
    });
    const copyBody = await copyRes.json();
    assert.equal(copyBody.code.copy_count, 1);

    // 7. Tweets older than 2 days are excluded from scanning
    const threeDaysAgoIso = new Date(Date.now() - 3.1 * 24 * 3600 * 1000).toISOString();
    const oneDayAgoIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const oldAndNewRes = await fetch(`${srv.baseUrl}/api/punters/${targetPunter.id}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tweets: [
          { id: 'old_t1', text: 'SportyBet code: OLD99X', created_at: threeDaysAgoIso },
          { id: 'new_t1', text: 'SportyBet code: NEW77K', created_at: oneDayAgoIso }
        ]
      })
    });
    const oldAndNewBody = await oldAndNewRes.json();
    assert.equal(oldAndNewBody.stats.scannedCount, 1);
    assert.equal(oldAndNewBody.stats.newCodesCount, 1);

    // 8. Default dashboard ('today') excludes yesterday's code while '2d' includes both
    const todayOnlyRes = await fetch(
      `${srv.baseUrl}/api/dashboard?favoritesOnly=true&punterId=${targetPunter.id}&todayStart=${encodeURIComponent(
        new Date(Date.now() - 60 * 60 * 1000).toISOString()
      )}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const todayOnlyDash = await todayOnlyRes.json();
    assert.deepEqual(
      todayOnlyDash.codes.map((c) => c.code),
      ['SP88Z4KM']
    );

    const twoDayRes = await fetch(
      `${srv.baseUrl}/api/dashboard?period=2d&favoritesOnly=true&punterId=${targetPunter.id}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const twoDayDash = await twoDayRes.json();
    assert.deepEqual(
      twoDayDash.codes.map((c) => c.code),
      ['SP88Z4KM', 'NEW77K']
    );
  } finally {
    await srv.close();
  }
});

test('3-day retention purges expired booking codes and scan logs automatically', async () => {
  const { createDatabase, purgeExpiredTweetsAndCodes } = await import('../server/db.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slipradar-purge-'));
  const db = createDatabase(path.join(tmpDir, 'purge.sqlite'));
  try {
    const now = Date.now();
    const expiredIso = new Date(now - 3.2 * 24 * 3600 * 1000).toISOString();
    const freshIso = new Date(now - 2.5 * 24 * 3600 * 1000).toISOString();

    const pInfo = db
      .prepare("INSERT INTO punters (handle, display_name, created_at) VALUES ('p1', '@p1', ?)")
      .run(freshIso);
    const pId = Number(pInfo.lastInsertRowid);

    db.prepare(
      `INSERT INTO booking_codes (punter_id, tweet_id, tweet_text, tweet_created_at, code, scraped_at)
       VALUES (?, 't_exp', 'code: EXP123', ?, 'EXP123', ?),
              (?, 't_ok', 'code: KEEPM3', ?, 'KEEPM3', ?)`
    ).run(pId, expiredIso, freshIso, pId, freshIso, freshIso);

    db.prepare(
      `INSERT INTO scan_logs (punter_id, tweet_id, tweet_text, tweet_created_at, has_booking_code, scanned_at)
       VALUES (?, 't_exp', 'old', ?, 1, ?), (?, 't_ok', 'fresh', ?, 1, ?)`
    ).run(pId, expiredIso, freshIso, pId, freshIso, freshIso);

    const purged = purgeExpiredTweetsAndCodes(db);
    assert.equal(purged.deletedCodes, 1);
    assert.equal(purged.deletedLogs, 1);

    const remaining = db.prepare('SELECT code FROM booking_codes').all();
    assert.deepEqual(
      remaining.map((r) => r.code),
      ['KEEPM3']
    );
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createStore selects Supabase store when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set', async () => {
  const { createStore } = await import('../server/store.js');
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevAnon = process.env.SUPABASE_ANON_KEY;
  try {
    process.env.SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
    process.env.SUPABASE_ANON_KEY = 'anon-test-key';
    const store = createStore();
    assert.equal(store.authMode, 'supabase');
    assert.equal(store.publicConfig.authProvider, 'supabase');
    assert.equal(store.publicConfig.supabaseUrl, 'https://example-project.supabase.co');
    assert.equal(store.publicConfig.supabaseAnonKey, 'anon-test-key');
  } finally {
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
    if (prevAnon === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = prevAnon;
  }
});
