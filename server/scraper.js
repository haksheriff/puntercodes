import * as cheerio from 'cheerio';
import { recognizeBookingCodes, SETTLED_WIN_REGEX } from './codeRecognizer.js';
import { recognizeCodesFromImageUrl } from './imageRecognizer.js';
import {
  DEFAULT_NITTER_INSTANCES,
  SCAN_WINDOW_DAYS
} from './db.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const mirrorCooldownUntil = new Map();
let syndicationCooldownUntil = 0;
let dynamicMirrorCache = { fetchedAt: 0, urls: [] };
let mirrorRoundRobinIdx = 0;

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/json,application/xml,text/xml;q=0.9,*/*;q=0.8',
        ...(options.headers || {})
      }
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Parse X Syndication timeline HTML (__NEXT_DATA__) into normalized tweets.
 */
export function parseSyndicationHtml(html, handle) {
  const $ = cheerio.load(html);
  const nextDataRaw = $('#__NEXT_DATA__').html();
  if (!nextDataRaw) {
    throw new Error('Syndication page did not contain __NEXT_DATA__');
  }
  const data = JSON.parse(nextDataRaw);
  const entries = data?.props?.pageProps?.timeline?.entries || [];
  const tweets = [];
  let profile = null;

  for (const entry of entries) {
    const tweet = entry?.content?.tweet;
    if (!tweet) continue;
    if (!profile && tweet.user) {
      const rawPic = tweet.user.profile_image_url_https || tweet.user.profile_image_url || '';
      profile = {
        displayName: tweet.user.name || `@${handle}`,
        bio: tweet.user.description || '',
        avatarUrl: rawPic ? rawPic.replace(/_normal(\.[a-z]+)$/i, '_400x400$1') : ''
      };
    }
    const id = String(tweet.id_str || tweet.id || '');
    let text = tweet.full_text || tweet.text || '';
    for (const u of tweet.entities?.urls || []) {
      if (u?.url && u?.expanded_url) {
        text = text.split(u.url).join(u.expanded_url);
      }
    }
    const createdAt = tweet.created_at
      ? new Date(tweet.created_at).toISOString()
      : new Date().toISOString();

    const mediaSet = new Set();
    for (const m of tweet.extended_entities?.media || tweet.entities?.media || []) {
      if (m?.type === 'photo' || !m?.type) {
        if (m.media_url_https) mediaSet.add(m.media_url_https);
      }
    }
    for (const ph of tweet.photos || []) {
      if (ph?.url) mediaSet.add(ph.url);
    }

    if (id && (text || mediaSet.size > 0)) {
      tweets.push({
        id,
        text,
        created_at: createdAt,
        url: `https://x.com/${handle}/status/${id}`,
        mediaUrls: Array.from(mediaSet)
      });
    }
  }

  return { tweets, profile };
}

/**
 * Parse Nitter RSS XML feed into normalized tweets.
 */
export function parseNitterRss(xml, handle, baseUrl = '') {
  const $ = cheerio.load(xml, { xmlMode: true });
  const items = $('item');
  const tweets = [];
  const channelTitle = $('channel > title').first().text().trim();
  let channelImage = $('channel > image > url').first().text().trim();
  if (channelImage && !/^https?:\/\//i.test(channelImage) && baseUrl) {
    channelImage = `${baseUrl.replace(/\/+$/, '')}/${channelImage.replace(/^\/+/, '')}`;
  }

  items.each((_, el) => {
    const item = $(el);
    const link = item.find('link').text().trim() || item.find('guid').text().trim();
    const rawTitle = item.find('title').text().trim();
    const rawDesc = item.find('description').text().trim();
    const pubDate = item.find('pubDate').text().trim();

    // Normalize <br> and </p> into newlines before stripping HTML tags from description
    const normalizedHtml = (rawDesc || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n');
    const descDoc = cheerio.load(normalizedHtml);

    // Remove quoted tweets (Nitter wraps quoted tweets in <blockquote>) so quotes are never parsed as this punter's codes
    const hadQuote = descDoc('blockquote').length > 0;
    descDoc('blockquote').remove();

    // Expand truncated link text (e.g. "stake.com/sports/home?iid=sp…") with the full href URL
    descDoc('a').each((__, aEl) => {
      const href = (descDoc(aEl).attr('href') || '').trim();
      const label = descDoc(aEl).text().trim();
      if (href && /^https?:\/\//i.test(href) && (label.includes('…') || label.includes('...') || label.includes('stake.com'))) {
        descDoc(aEl).text(href);
      }
    });

    const descText = descDoc.text().replace(/\n{3,}/g, '\n\n').trim();
    const text = descText || (hadQuote ? '' : rawTitle);
    const mediaUrls = [];
    descDoc('img').each((__, imgEl) => {
      const src = descDoc(imgEl).attr('src');
      if (!src) return;
      if (src.startsWith('http://') || src.startsWith('https://')) {
        mediaUrls.push(src);
      } else if (baseUrl) {
        mediaUrls.push(`${baseUrl.replace(/\/+$/, '')}/${src.replace(/^\/+/, '')}`);
      }
    });

    const statusMatch = link.match(/https?:\/\/[^/]+\/([^/]+)\/status\/(\d+)/) || link.match(/status\/(\d+)/);
    const tweetAuthor = statusMatch && statusMatch[2] ? statusMatch[1] : handle;
    const tweetId = statusMatch ? (statusMatch[2] || statusMatch[1]) : Buffer.from(link || text).toString('base64').slice(0, 24);

    if (text || mediaUrls.length > 0) {
      tweets.push({
        id: tweetId,
        text,
        created_at: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
        url: statusMatch ? `https://x.com/${tweetAuthor}/status/${tweetId}` : link,
        mediaUrls
      });
    }
  });

  const profile = channelTitle || channelImage
    ? {
        displayName: channelTitle ? channelTitle.replace(/\s*\/\s*@.*$/, '').trim() : handle,
        bio: '',
        avatarUrl: channelImage || ''
      }
    : null;

  return { tweets, profile };
}

async function fetchFromXApi(handle, bearerToken) {
  const userRes = await fetchWithTimeout(
    `https://api.twitter.com/2/users/by/username/${encodeURIComponent(handle)}?user.fields=name,description,profile_image_url`,
    { headers: { Authorization: `Bearer ${bearerToken}` } }
  );
  if (!userRes.ok) {
    throw new Error(`X API user lookup failed (${userRes.status})`);
  }
  const userJson = await userRes.json();
  const user = userJson?.data;
  if (!user?.id) {
    throw new Error(`X user @${handle} not found`);
  }

  const startTimeIso = new Date(Date.now() - SCAN_WINDOW_DAYS * 24 * 3600 * 1000).toISOString();
  const tweetsRes = await fetchWithTimeout(
    `https://api.twitter.com/2/users/${user.id}/tweets?max_results=50&exclude=retweets&start_time=${encodeURIComponent(startTimeIso)}&tweet.fields=created_at,text,attachments&expansions=attachments.media_keys&media.fields=url,preview_image_url,type`,
    { headers: { Authorization: `Bearer ${bearerToken}` } }
  );
  if (!tweetsRes.ok) {
    throw new Error(`X API tweets fetch failed (${tweetsRes.status})`);
  }
  const tweetsJson = await tweetsRes.json();
  const mediaByKey = new Map();
  for (const m of tweetsJson?.includes?.media || []) {
    if (m.type === 'photo' && (m.url || m.preview_image_url)) {
      mediaByKey.set(m.media_key, m.url || m.preview_image_url);
    }
  }
  const tweets = (tweetsJson?.data || []).map((t) => ({
    id: String(t.id),
    text: t.text,
    created_at: t.created_at || new Date().toISOString(),
    url: `https://x.com/${handle}/status/${t.id}`,
    mediaUrls: (t.attachments?.media_keys || []).map((k) => mediaByKey.get(k)).filter(Boolean)
  }));

  const rawPic = user.profile_image_url || '';
  return {
    source: 'x_api',
    profile: {
      displayName: user.name || `@${handle}`,
      bio: user.description || '',
      avatarUrl: rawPic ? rawPic.replace(/_normal(\.[a-z]+)$/i, '_400x400$1') : ''
    },
    tweets
  };
}

async function fetchFromSyndication(handle) {
  const url = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}`;
  const res = await fetchWithTimeout(url, {}, 4500);
  if (!res.ok) {
    throw new Error(`X Syndication returned HTTP ${res.status}`);
  }
  const html = await res.text();
  const parsed = parseSyndicationHtml(html, handle);
  return {
    source: 'syndication',
    profile: parsed.profile,
    tweets: parsed.tweets
  };
}

async function getDynamicHealthyMirrors() {
  const now = Date.now();
  if (now - dynamicMirrorCache.fetchedAt < 30 * 60 * 1000 && dynamicMirrorCache.urls.length > 0) {
    return dynamicMirrorCache.urls;
  }
  dynamicMirrorCache.fetchedAt = now;
  try {
    const res = await fetchWithTimeout('https://status.d420.de/api/v1/instances', {}, 3500);
    if (!res.ok) return dynamicMirrorCache.urls;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return dynamicMirrorCache.urls;
    const data = await res.json();
    const urls = (data?.hosts || [])
      .filter((h) => h.rss && h.healthy && h.url)
      .map((h) => String(h.url).trim().replace(/\/+$/, ''));
    if (urls.length > 0) {
      dynamicMirrorCache.urls = urls;
    }
  } catch {
    // Ignore directory fetch errors and use configured defaults
  }
  return dynamicMirrorCache.urls;
}

async function fetchFromNitterMirrors(handle, configuredMirrors) {
  const baseList = configuredMirrors.map((m) => m.trim().replace(/\/+$/, '')).filter(Boolean);
  const dynamic = baseList.length >= 3 ? [] : await getDynamicHealthyMirrors();
  const allMirrors = Array.from(new Set([...baseList, ...dynamic]));
  if (!allMirrors.length) {
    throw new Error('No Nitter mirrors configured');
  }

  const now = Date.now();
  const startIdx = mirrorRoundRobinIdx % allMirrors.length;
  mirrorRoundRobinIdx += 1;

  const rotated = [...allMirrors.slice(startIdx), ...allMirrors.slice(0, startIdx)];
  const ready = rotated.filter((m) => (mirrorCooldownUntil.get(m) || 0) <= now);
  const candidates = (ready.length > 0 ? ready : rotated).slice(0, 3);

  const errors = [];
  for (const cleanBase of candidates) {
    try {
      const res = await fetchWithTimeout(`${cleanBase}/${encodeURIComponent(handle)}/rss`, {}, 3500);
      if (!res.ok) {
        if (res.status === 429 || res.status === 403 || res.status === 451 || res.status >= 500) {
          mirrorCooldownUntil.set(cleanBase, Date.now() + 60 * 1000);
        }
        errors.push(`${cleanBase}: HTTP ${res.status}`);
        continue;
      }
      const xml = await res.text();
      if (!xml.includes('<rss') && !xml.includes('<item>')) {
        mirrorCooldownUntil.set(cleanBase, Date.now() + 60 * 1000);
        errors.push(`${cleanBase}: not an RSS feed`);
        continue;
      }
      const parsed = parseNitterRss(xml, handle, cleanBase);
      return {
        source: `nitter (${cleanBase.replace(/^https?:\/\//, '')})`,
        profile: parsed.profile,
        tweets: parsed.tweets
      };
    } catch (err) {
      mirrorCooldownUntil.set(cleanBase, Date.now() + 30 * 1000);
      errors.push(`${cleanBase}: ${err.message}`);
    }
  }

  throw new Error(errors.join('; ') || 'All Nitter mirrors failed');
}

async function fetchFromSocialData(handle, apiKey) {
  const userRes = await fetchWithTimeout(
    `https://api.socialdata.tools/twitter/user/${encodeURIComponent(handle)}`,
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } }
  );
  if (!userRes.ok) {
    throw new Error(`SocialData user lookup failed (${userRes.status})`);
  }
  const user = await userRes.json();
  if (!user?.id_str) {
    throw new Error(`SocialData user @${handle} not found`);
  }

  const tweetsRes = await fetchWithTimeout(
    `https://api.socialdata.tools/twitter/user/${user.id_str}/tweets`,
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } }
  );
  if (!tweetsRes.ok) {
    throw new Error(`SocialData tweets fetch failed (${tweetsRes.status})`);
  }
  const tweetsJson = await tweetsRes.json();
  const rawTweets = tweetsJson?.tweets || [];
  const tweets = rawTweets.map((t) => {
    const mediaUrls = (t.entities?.media || [])
      .filter((m) => m.type === 'photo' && m.media_url_https)
      .map((m) => m.media_url_https);
    return {
      id: String(t.id_str || t.id),
      text: t.full_text || t.text || '',
      created_at: t.tweet_created_at ? new Date(t.tweet_created_at).toISOString() : new Date().toISOString(),
      url: `https://x.com/${handle}/status/${t.id_str || t.id}`,
      mediaUrls
    };
  });

  const rawSocialPic = user.profile_image_url_https || user.profile_image_url || '';
  return {
    source: 'socialdata',
    profile: {
      displayName: user.name || handle,
      bio: user.description || '',
      avatarUrl: rawSocialPic ? rawSocialPic.replace(/_normal(\.[a-z]+)$/i, '_400x400$1') : ''
    },
    tweets
  };
}

async function fetchTimeline(handle, { source, apiKey }) {
  const host = source === 'blipbird' ? 'api.blipbird.com' : 'api.twitterapi.io';
  const res = await fetchWithTimeout(
    `https://${host}/twitter/user/last_tweets?userName=${encodeURIComponent(handle)}`,
    { headers: { 'X-API-Key': apiKey, Accept: 'application/json' }, redirect: 'error' }
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const json = await res.json();
  const rawTweets = json?.data?.tweets ?? json?.tweets;
  if (json?.status === 'error' || !Array.isArray(rawTweets)) {
    throw new Error('Invalid timeline response');
  }
  let profileName = handle;
  let profileBio = '';
  let profilePic = '';

  const tweets = rawTweets.map((t) => {
    if (t.author?.name) profileName = t.author.name;
    if (t.author?.description) profileBio = t.author.description;
    if (t.author?.profilePicture) profilePic = t.author.profilePicture;
    const mediaUrls = (t.extendedEntities?.media || t.media || [])
      .map((m) => m.media_url_https || m.url)
      .filter(Boolean);
    return {
      id: String(t.id),
      text: t.text || '',
      created_at: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString(),
      url: t.url || `https://x.com/${handle}/status/${t.id}`,
      mediaUrls
    };
  });

  return {
    source,
    profile: { displayName: profileName, bio: profileBio, avatarUrl: profilePic },
    tweets
  };
}

/**
 * Fetches recent tweets for a handle across configured strategies.
 */
export async function fetchTweetsForHandle(store, handle) {
  const bearerToken = (await store.getSetting('x_bearer_token', '')) || process.env.X_BEARER_TOKEN || '';
  const socialDataKey = (await store.getSetting('socialdata_api_key', '')) || process.env.SOCIALDATA_API_KEY || '';
  const blipbirdKey = process.env.BLIPBIRD_API_KEY?.trim();
  const timeline = blipbirdKey
    ? { source: 'blipbird', apiKey: blipbirdKey }
    : { source: 'twitterapi.io', apiKey: (await store.getSetting('twitterapi_io_key', '')) || process.env.TWITTERAPI_IO_KEY };
  const nitterRaw = await store.getSetting('nitter_instances', DEFAULT_NITTER_INSTANCES);
  const mirrors = nitterRaw.split(',').map((s) => s.trim()).filter(Boolean);

  const errors = [];

  if (bearerToken) {
    try {
      return await fetchFromXApi(handle, bearerToken);
    } catch (err) {
      errors.push(`X API: ${err.message}`);
    }
  }

  if (timeline.apiKey) {
    try {
      return await fetchTimeline(handle, timeline);
    } catch (err) {
      errors.push(`${timeline.source}: ${err.message}`);
    }
  }

  if (socialDataKey) {
    try {
      return await fetchFromSocialData(handle, socialDataKey);
    } catch (err) {
      errors.push(`SocialData: ${err.message}`);
    }
  }

  try {
    return await fetchFromNitterMirrors(handle, mirrors);
  } catch (err) {
    errors.push(`Nitter RSS: ${err.message}`);
  }

  if (Date.now() > syndicationCooldownUntil) {
    try {
      const syndicationResult = await fetchFromSyndication(handle);
      if (syndicationResult.tweets.length > 0) {
        return syndicationResult;
      }
      errors.push('X Syndication: 0 public tweets returned');
    } catch (err) {
      if (String(err.message).includes('429')) {
        syndicationCooldownUntil = Date.now() + 5 * 60 * 1000;
      }
      errors.push(`X Syndication: ${err.message}`);
    }
  } else {
    errors.push('X Syndication: skipped (rate-limited HTTP 429 cooldown)');
  }

  throw new Error(errors.join(' | '));
}

/**
 * Runs booking code recognition on tweets (including attached screenshots) and persists results.
 */
export async function ingestTweetsForPunter(store, punter, tweets, source = 'live', options = {}) {
  const nowIso = new Date().toISOString();
  const scanCutoffMs = Date.now() - SCAN_WINDOW_DAYS * 24 * 3600 * 1000;

  const recentTweets = options.ignoreScanWindow
    ? tweets
    : tweets.filter((t) => {
        if (!t.created_at) return true;
        const ts = new Date(t.created_at).getTime();
        return Number.isNaN(ts) || ts >= scanCutoffMs;
      });

  const alreadyScannedIds = await store.getScanLogTweetIds(punter.id);
  const logEntries = [];
  const codeEntries = [];

  let scannedCount = 0;
  let matchedTweetsCount = 0;

  for (const tweet of recentTweets) {
    const alreadyScanned = alreadyScannedIds.has(String(tweet.id));
    const textRecognized = recognizeBookingCodes(tweet.text, {
      defaultBookmaker: punter.specialty_bookmaker
    }).map((item) => ({
      ...item,
      sourceType: item.sourceType || 'text',
      mediaUrl: '',
      bookingUrl: item.bookingUrl || ''
    }));

    const isSettledWin = SETTLED_WIN_REGEX.test(tweet.text || '');
    const withinOcrBudget = !options.ocrDeadlineMs || Date.now() < options.ocrDeadlineMs;

    const imageRecognized = [];
    if (
      !alreadyScanned &&
      !isSettledWin &&
      withinOcrBudget &&
      textRecognized.length === 0 &&
      options.scanImages !== false &&
      Array.isArray(tweet.mediaUrls) &&
      tweet.mediaUrls.length > 0
    ) {
      for (const mediaUrl of tweet.mediaUrls.slice(0, 2)) {
        try {
          const ocrResult = await recognizeCodesFromImageUrl(mediaUrl, {
            defaultBookmaker: punter.specialty_bookmaker
          });
          for (const item of ocrResult.codes) {
            imageRecognized.push({
              ...item,
              sourceType: 'screenshot',
              mediaUrl,
              ocrExcerpt: ocrResult.ocrText
            });
          }
        } catch {
          // Ignore individual image fetch/OCR failures so remaining tweets continue
        }
      }
    }

    // Merge text + screenshot codes (deduped by code)
    const mergedByCode = new Map();
    for (const item of [...textRecognized, ...imageRecognized]) {
      if (!mergedByCode.has(item.code)) {
        mergedByCode.set(item.code, item);
      }
    }

    const recognized = Array.from(mergedByCode.values());
    const hasCode = recognized.length > 0;
    if (hasCode) matchedTweetsCount += 1;

    logEntries.push({
      punterId: punter.id,
      tweetId: String(tweet.id),
      tweetText: tweet.text || '[Screenshot tweet]',
      tweetCreatedAt: tweet.created_at || nowIso,
      hasBookingCode: hasCode,
      source,
      scannedAt: nowIso
    });
    scannedCount += 1;

    for (const item of recognized) {
      const displayTweetText =
        tweet.text && tweet.text.trim()
          ? tweet.text
          : item.ocrExcerpt
          ? `[Screenshot OCR]\n${item.ocrExcerpt}`
          : '[Screenshot]';

      codeEntries.push({
        punterId: punter.id,
        tweetId: String(tweet.id),
        tweetUrl: tweet.url || `https://x.com/${punter.handle}/status/${tweet.id}`,
        tweetText: displayTweetText,
        tweetCreatedAt: tweet.created_at || nowIso,
        code: item.code,
        bookmaker: item.bookmaker,
        odds: item.odds,
        confidence: item.confidence,
        matchReason: item.matchReason,
        sourceType: item.sourceType,
        mediaUrl: item.mediaUrl || '',
        bookingUrl: item.bookingUrl || '',
        scrapedAt: nowIso
      });
    }
  }

  await store.upsertScanLogsBatch(logEntries);
  const newCodesCount = await store.insertBookingCodesBatch(codeEntries);

  if (!options.skipStatusUpdate) {
    const statusLabel = source === 'demo' ? 'demo' : 'ok';
    const message =
      source === 'demo'
        ? 'Sample data loaded — add real @handles to scrape live'
        : `Scanned ${scannedCount} tweets, found ${matchedTweetsCount} slip tweets (${newCodesCount} new codes)`;

    await store.updatePunterScanStatus(punter.id, {
      lastScannedAt: nowIso,
      status: statusLabel,
      source,
      message
    });
  }

  await store.purgeExpired();
  return { scannedCount, matchedTweetsCount, newCodesCount };
}

/**
 * Scrapes a single punter from live Twitter/X sources and persists results.
 */
export async function scanPunter(store, punter, options = {}) {
  if (punter.is_demo) {
    return {
      punterId: punter.id,
      handle: punter.handle,
      status: 'demo',
      scannedCount: 0,
      newCodesCount: 0,
      message: 'Sample demo account (skipped live network scrape)'
    };
  }

  try {
    const fetched = await fetchTweetsForHandle(store, punter.handle);
    if (fetched.profile) {
      await store.updatePunterProfile(punter.id, {
        displayName: fetched.profile.displayName || '',
        bio: fetched.profile.bio || '',
        avatarUrl: fetched.profile.avatarUrl || ''
      });
    }
    const stats = await ingestTweetsForPunter(store, punter, fetched.tweets, fetched.source, options);
    return {
      punterId: punter.id,
      handle: punter.handle,
      status: 'ok',
      source: fetched.source,
      ...stats,
      message: `Scanned ${stats.scannedCount} tweets via ${fetched.source} (${stats.newCodesCount} new codes)`
    };
  } catch (err) {
    const nowIso = new Date().toISOString();
    await store.updatePunterScanStatus(punter.id, {
      lastScannedAt: nowIso,
      status: 'error',
      source: '',
      message: err.message
    });

    return {
      punterId: punter.id,
      handle: punter.handle,
      status: 'error',
      scannedCount: 0,
      newCodesCount: 0,
      message: err.message
    };
  }
}
