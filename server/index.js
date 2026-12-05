import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeHandle } from './db.js';
import { createStore } from './store.js';
import { ingestTweetsForPunter, scanPunter } from './scraper.js';
import { recognizeCodesFromImageBuffer, recognizeCodesFromImageUrl } from './imageRecognizer.js';
import { recognizeBookingCodes } from './codeRecognizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export function createApp(customDbPath = null) {
  const store = createStore(customDbPath);
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  async function getAuthUser(req) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : String(req.headers['x-session-token'] || '').trim();
    if (!token) return null;
    return store.verifyAccessToken(token);
  }

  // Public auth/runtime config for client
  app.get('/api/config', (_req, res) => {
    res.json(store.publicConfig);
  });

  // Auth endpoints (local SQLite fallback; Supabase Auth runs directly on client when enabled)
  app.post('/api/auth/register', async (req, res) => {
    if (store.authMode === 'supabase') {
      return res.status(400).json({ error: 'Sign up using Supabase Auth in the login modal.' });
    }
    const result = await store.registerLocal(req.body || {});
    if (result.error) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    res.status(201).json({ token: result.token, user: result.user });
  });

  app.post('/api/auth/login', async (req, res) => {
    if (store.authMode === 'supabase') {
      return res.status(400).json({ error: 'Log in using Supabase Auth in the login modal.' });
    }
    const result = await store.loginLocal(req.body || {});
    if (result.error) {
      return res.status(result.status || 401).json({ error: result.error });
    }
    res.json({ token: result.token, user: result.user });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : String(req.headers['x-session-token'] || '').trim();
    await store.logoutLocal(token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', async (req, res) => {
    const user = await getAuthUser(req);
    res.json({ user });
  });

  // Dashboard state (punters + codes + settings + authConfig)
  app.get('/api/dashboard', async (req, res) => {
    try {
      const user = await getAuthUser(req);
      const data = await store.getDashboard({
        userId: user ? user.id : null,
        period: req.query.period || 'today',
        todayStart: typeof req.query.todayStart === 'string' ? req.query.todayStart : null,
        favoritesOnly: req.query.favoritesOnly === 'true',
        punterId: req.query.punterId ? Number(req.query.punterId) : null,
        bookmaker: req.query.bookmaker || 'all',
        search: req.query.search || ''
      });
      res.json({
        user,
        authConfig: store.publicConfig,
        ...data
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // List punters
  app.get('/api/punters', async (req, res) => {
    const user = await getAuthUser(req);
    const punters = await store.listPunters(user ? user.id : null);
    res.json({ punters });
  });

  // Add single or bulk punters
  app.post('/api/punters', async (req, res) => {
    const { handle, handles, displayName, specialtyBookmaker, isFavorite, isSelected } = req.body || {};

    const rawEntries = [];
    if (Array.isArray(handles)) {
      rawEntries.push(...handles);
    } else if (typeof handles === 'string') {
      rawEntries.push(...handles.split(/[\n,;]+/));
    }
    if (typeof handle === 'string' && handle.trim()) {
      rawEntries.push(...handle.split(/[\n,;]+/));
    }

    const normalized = Array.from(new Set(rawEntries.map(normalizeHandle).filter(Boolean)));
    if (normalized.length === 0) {
      return res.status(400).json({ error: 'Provide at least one valid Twitter/X handle or profile URL.' });
    }

    const user = await getAuthUser(req);
    const result = await store.addPunters({
      handles: normalized,
      displayName,
      specialtyBookmaker,
      isSelected,
      isFavorite,
      userId: user ? user.id : null
    });

    res.status(201).json(result);
  });

  // Update punter (per-user favorite, selected, displayName, specialtyBookmaker)
  app.patch('/api/punters/:id', async (req, res) => {
    const user = await getAuthUser(req);
    const result = await store.updatePunter(req.params.id, req.body || {}, user ? user.id : null);
    if (result.notFound) return res.status(404).json({ error: 'Punter not found' });
    if (result.unauthorized) {
      return res.status(401).json({ error: 'Please log in to add or remove favourite punters.' });
    }
    res.json({ punter: result.punter, punters: result.punters });
  });

  // Bulk select/deselect punters
  app.post('/api/punters/bulk-select', async (req, res) => {
    const user = await getAuthUser(req);
    const { is_selected } = req.body || {};
    const punters = await store.bulkSelectPunters(Boolean(is_selected), user ? user.id : null);
    res.json({ punters });
  });

  // Delete a punter
  app.delete('/api/punters/:id', async (req, res) => {
    const user = await getAuthUser(req);
    const punters = await store.deletePunter(req.params.id, user ? user.id : null);
    res.json({ ok: true, punters });
  });

  // Clear demo punters
  app.delete('/api/demo', async (req, res) => {
    const user = await getAuthUser(req);
    const punters = await store.clearDemoPunters(user ? user.id : null);
    res.json({ ok: true, punters });
  });

  // Scan selected punters (or a specific punterId)
  app.post('/api/scan', async (req, res) => {
    const user = await getAuthUser(req);
    const { punterId, favoritesOnly } = req.body || {};

    const targetRes = await store.getScanTargets({
      punterId: punterId ? Number(punterId) : null,
      favoritesOnly: Boolean(favoritesOnly),
      userId: user ? user.id : null
    });

    if (targetRes.notFound) return res.status(404).json({ error: 'Punter not found' });
    if (targetRes.unauthorized) {
      return res.status(401).json({ error: 'Please log in to scan your favourite punters.' });
    }

    const targets = targetRes.targets || [];
    const results = new Array(targets.length);
    const concurrency = Math.min(process.env.VERCEL ? 4 : 2, targets.length || 1);
    const ocrDeadlineMs = process.env.VERCEL
      ? Date.now() + (punterId ? 8000 : 12000)
      : 0;
    let cursor = 0;

    async function worker() {
      while (cursor < targets.length) {
        const idx = cursor++;
        results[idx] = await scanPunter(store, targets[idx], { ocrDeadlineMs });
        if (cursor < targets.length) {
          await new Promise((r) => setTimeout(r, process.env.VERCEL ? 200 : 350));
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    res.json({
      scannedAt: new Date().toISOString(),
      results,
      punters: await store.listPunters(user ? user.id : null)
    });
  });

  // Manual tweet paste / ingest for a punter
  app.post('/api/punters/:id/ingest', async (req, res) => {
    const punter = await store.getPunterById(req.params.id);
    if (!punter) return res.status(404).json({ error: 'Punter not found' });

    const { tweetsText, tweets } = req.body || {};
    let parsedTweets = [];

    if (Array.isArray(tweets)) {
      parsedTweets = tweets.map((t, idx) => ({
        id: t.id || `manual_${Date.now()}_${idx}`,
        text: String(t.text || ''),
        created_at: t.created_at || new Date().toISOString(),
        url: t.url || '',
        mediaUrls: Array.isArray(t.mediaUrls) ? t.mediaUrls : []
      }));
    } else if (typeof tweetsText === 'string' && tweetsText.trim()) {
      const blocks = tweetsText.split(/\n\s*---+\s*\n|\n{2,}/).map((b) => b.trim()).filter(Boolean);
      parsedTweets = blocks.map((block, idx) => ({
        id: `manual_${Date.now()}_${idx}`,
        text: block,
        created_at: new Date().toISOString()
      }));
    }

    if (parsedTweets.length === 0) {
      return res.status(400).json({ error: 'Provide tweetsText or tweets array.' });
    }

    const user = await getAuthUser(req);
    const stats = await ingestTweetsForPunter(store, punter, parsedTweets, 'manual');
    res.json({ ok: true, stats, punters: await store.listPunters(user ? user.id : null) });
  });

  // Upload or link a betting-slip screenshot for a punter (OCR + code recognition)
  app.post('/api/punters/:id/ingest-screenshot', async (req, res) => {
    const punter = await store.getPunterById(req.params.id);
    if (!punter) return res.status(404).json({ error: 'Punter not found' });

    const { imageBase64, imageUrl, caption } = req.body || {};
    if (!imageBase64 && !imageUrl) {
      return res.status(400).json({ error: 'Provide imageBase64 or imageUrl.' });
    }

    try {
      let ocrResult;
      if (imageBase64) {
        const cleanedB64 = String(imageBase64).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const buf = Buffer.from(cleanedB64, 'base64');
        ocrResult = await recognizeCodesFromImageBuffer(buf, {
          defaultBookmaker: punter.specialty_bookmaker
        });
      } else {
        ocrResult = await recognizeCodesFromImageUrl(imageUrl, {
          defaultBookmaker: punter.specialty_bookmaker
        });
      }

      const tweetId = `img_${Date.now()}`;
      const nowIso = new Date().toISOString();
      const tweetText = (caption && caption.trim())
        ? `${caption.trim()}\n\n[Screenshot OCR]\n${ocrResult.ocrText}`
        : `[Screenshot OCR]\n${ocrResult.ocrText}`;

      await store.upsertScanLog({
        punterId: punter.id,
        tweetId,
        tweetText,
        tweetCreatedAt: nowIso,
        hasBookingCode: ocrResult.codes.length > 0,
        source: 'screenshot',
        scannedAt: nowIso
      });

      let newCodesCount = 0;
      for (const item of ocrResult.codes) {
        const inserted = await store.insertBookingCode({
          punterId: punter.id,
          tweetId,
          tweetUrl: '',
          tweetText,
          tweetCreatedAt: nowIso,
          code: item.code,
          bookmaker: item.bookmaker,
          odds: item.odds,
          confidence: item.confidence,
          matchReason: item.matchReason,
          sourceType: 'screenshot',
          mediaUrl: imageUrl || '',
          bookingUrl: '',
          scrapedAt: nowIso
        });
        if (inserted) newCodesCount += 1;
      }

      const user = await getAuthUser(req);
      res.json({
        ok: true,
        ocrText: ocrResult.ocrText,
        recognized: ocrResult.codes,
        newCodesCount,
        punters: await store.listPunters(user ? user.id : null)
      });
    } catch (err) {
      res.status(500).json({ error: `Screenshot OCR failed: ${err.message}` });
    }
  });

  // Test the booking code recognizer on arbitrary text
  app.post('/api/recognize-preview', (req, res) => {
    const { text, defaultBookmaker, isScreenshot } = req.body || {};
    const recognized = recognizeBookingCodes(text || '', { defaultBookmaker, isScreenshot });
    res.json({ recognized });
  });

  // Test the screenshot OCR recognizer on an uploaded image
  app.post('/api/recognize-screenshot-preview', async (req, res) => {
    const { imageBase64, defaultBookmaker } = req.body || {};
    if (!imageBase64) return res.status(400).json({ error: 'Provide imageBase64.' });
    try {
      const cleanedB64 = String(imageBase64).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const buf = Buffer.from(cleanedB64, 'base64');
      const result = await recognizeCodesFromImageBuffer(buf, { defaultBookmaker });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Record a copy/open action
  app.post('/api/codes/:id/copy', async (req, res) => {
    const updated = await store.recordCodeCopy(req.params.id);
    if (!updated) return res.status(404).json({ error: 'Code not found' });
    res.json({ code: updated });
  });

  // Recent scan logs
  app.get('/api/scan-logs', async (req, res) => {
    const punterId = req.query.punterId ? Number(req.query.punterId) : null;
    const logs = await store.getScanLogs(punterId);
    res.json({ logs });
  });

  // Save scraper settings
  app.post('/api/settings', async (req, res) => {
    const settings = await store.saveSettings(req.body || {});
    res.json({ ok: true, settings });
  });

  // Serve built frontend in non-Vercel production if dist/ exists
  const distDir = path.join(ROOT_DIR, 'dist');
  if (!process.env.VERCEL && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, store, db: { close: () => store.close() } };
}

// Start HTTP server if run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT || 3001);
  const { app, store } = createApp();

  // Optional background auto-scan scheduler + periodic 3-day cleanup
  let lastAutoScanAt = 0;
  setInterval(async () => {
    await store.purgeExpired();
    const mins = Number(await store.getSetting('auto_scan_minutes', '0')) || 0;
    if (mins <= 0) return;
    if (Date.now() - lastAutoScanAt < mins * 60 * 1000) return;
    lastAutoScanAt = Date.now();
    const res = await store.getScanTargets({});
    for (const p of res.targets || []) {
      await scanPunter(store, p);
    }
  }, 60 * 1000);

  app.listen(PORT, () => {
    console.log(`Punter Codes API listening on http://localhost:${PORT} (${store.authMode} mode)`);
  });
}
