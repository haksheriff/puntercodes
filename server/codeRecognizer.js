import crypto from 'node:crypto';

const BOOKMAKER_RULES = [
  {
    name: 'SportyBet',
    regex: /\bsporty(?:bet)?\b|sportybet\.com|sporty\.bet|(?=.*bet successful)(?=.*custom code)|(?=.*free bet gift)(?=.*assign code)/is
  },
  {
    name: 'Bet9ja',
    regex: /\bbet9ja\b|bet9ja\.com|\bbooking\s*number\b|\bcoupon\s*check\b/i
  },
  {
    name: '1xBet',
    regex: /\b1xbet\b|1x\s*bet\b|1xbet\.com|\bsave\/load\b|\bsave\s*bet\s*slip\b|\bload\s*bet\s*slip\b/i
  },
  { name: 'MSport', regex: /\bmsport\b|msport\.com/i },
  { name: 'BetKing', regex: /\bbetking\b|betking\.com/i },
  { name: 'Betway', regex: /\bbetway\b|betway\.com/i },
  { name: 'Paripesa', regex: /\bparipesa\b/i },
  { name: '22Bet', regex: /\b22bet\b/i },
  { name: 'Melbet', regex: /\bmelbet\b/i },
  { name: 'BangBet', regex: /\bbangbet\b/i },
  { name: 'Betano', regex: /\bbetano\b/i },
  { name: 'Goka', regex: /\bgoka\b|goka\.ng|\bdigitain\b/i },
  {
    name: 'Stake',
    regex: /\bstake\.com\b|\bstake\.bet\b|\bstake\s+code\b|\bsport:\d{6,}\b|\best\.?\s*payout\b/i
  }
];

const BETTING_CONTEXT_REGEX = /\b(booking\s*code|bet\s*code|slip\s*code|load\s*code|share\s*code|custom\s*code|assign\s*code|booking\s*number|coupon\s*code|bet\s*successful|total\s*stake|potential\s*win(?:ning)?|reward\s*progress|open\s*bets|bet\s*id|est\.?\s*payout|total\s*odds|save\s*bet\s*slip|load\s*bet\s*slip|odds?|rollover|acca|accumulator|banker|ticket|bet\s*slip|slip|stake|over\s*\d|under\s*\d|btts|gg|sporty(?:bet)?|bet9ja|1xbet|msport|betking|betway|paripesa|22bet|melbet|betano|bangbet)\b/i;

const STOP_WORDS = new Set([
  'SPORTY', 'SPORTYBET', 'BET9JA', '1XBET', 'MSPORT', 'BETKING', 'BETWAY',
  'PARIPESA', 'MELBET', 'BETANO', 'BANGBET', 'BOOKING', 'CODES', 'TICKET',
  'ODDS', 'TODAY', 'BANKER', 'ROLLOVER', 'STAKE', 'SLIPS', 'BONUS',
  'PROMO', 'MATCH', 'GAMES', 'TOTAL', 'HOME', 'AWAY', 'DRAW', 'OVER',
  'UNDER', 'BTTS', 'VIP', 'FREE', 'TIPS', 'PUNTER', 'HTTPS', 'HTTP',
  'TWITTER', 'STATUS', 'CHECK', 'LOAD', 'PLAY', 'GOOD', 'LUCK', 'GREEN',
  'SUCCESSFUL', 'POTENTIAL', 'REWARD', 'PROGRESS', 'CUSTOM', 'ASSIGN',
  'COUPON', 'NUMBER', 'PAYOUT', 'AMOUNT', 'BALANCE', 'SETTLED', 'PENDING',
  'CASHOUT', 'GIFT', 'VIEW', 'OPEN', 'BETS', 'COPY', 'SHARE',
  'DIGITAIN', 'NCAA', 'NBA', 'EPL', 'UCL', 'TENNIS', 'SOCCER', 'FOOTBALL',
  'BASKETBALL', 'GOKA', 'REGISTER'
]);

/**
 * Detects mentioned bookmaker in tweet text.
 */
export function detectBookmaker(text, defaultBookmaker = 'General') {
  for (const rule of BOOKMAKER_RULES) {
    if (rule.regex.test(text)) {
      return rule.name;
    }
  }
  if (defaultBookmaker && defaultBookmaker !== 'Multi') {
    return defaultBookmaker;
  }
  return 'General';
}

/**
 * Extracts odds string from tweet text if mentioned (e.g. "6.45", "12+", "2.50").
 */
export function extractOdds(text) {
  const patterns = [
    /(?:total\s*)?odds?\s*[:=\-@]?\s*(\d+(?:\.\d+)?\+?)/i,
    /(\d+(?:\.\d+)?\+?)\s*odds?\b/i,
    /@\s*(\d+\.\d{1,2})\b/
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      return m[1];
    }
  }
  return '';
}

const NON_CODE_TOKEN_REGEX =
  /^(?:U\d{2}|O\d{2}|OVER[A-Z0-9]{1,8}|UNDER[A-Z0-9]{1,8}|H\d|A\d|1X2|HTFT|FT\d+|Q\d|76ERS|49ERS|\d+LEGMULTI|MULTIBET|SINGLEBET|\d+(?:MINS?|HRS?|HOURS?|SECS?|DAYS?|WKS?|MOS?|YRS?))$/i;

const REFERRAL_LINE_REGEX =
  /^(?:.*?\b(?:register\s+(?:here|now|a\s+\w+\s+account|\w+\s+here)|create\s+account|sign\s*up|welcome\s+bonus|first\s+deposit)\b.*)$/i;

const PROMO_PAIR_REGEX =
  /\b(?:promo|referral|ref|invite|bonus|affiliate|partner|welcome|discount)\s*(?:code|id)\s*(?:is|[:=\-–—👉👇➡️]|\s)+\s*[A-Za-z0-9_]+\b/gi;

const AFFILIATE_URL_REGEX =
  /(?:https?:\/\/)?[^\s]*[?&](?:c|ref|aff|referral|promo)=[^\s]*/gi;

export const SETTLED_WIN_REGEX =
  /\b(?:combo\s+won|paid\s+out|cashed\s+out|ticket\s+won|bet\s+won|slip\s+won|won\s*[₦$£€]\s*\d)\b/i;

const DIRECT_BET_LINK_REGEX =
  /https?:\/\/(?:www\.)?stake\.(?:com|bet)\/sports\/[^\s)\]]+/gi;

function isDirectBetSlipUrl(url) {
  if (!url) return false;
  if (/[?&](?:c|ref|aff|referral|promo)=/i.test(url)) return false;
  if (/\/(?:promotions|register|join|signup|blog|vip)\b/i.test(url)) return false;
  return /(?:iid=|betId=|operation=|modal=bet)/i.test(url);
}

function buildLinkIdentifier(url) {
  try {
    const decoded = decodeURIComponent(url);
    const iidMatch = decoded.match(/[?&](?:iid|betId)=([^&\s]+)/i);
    if (iidMatch && iidMatch[1]) {
      return iidMatch[1].toUpperCase();
    }
  } catch {
    // Ignore URI decode errors
  }
  const hash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 8).toUpperCase();
  return `LINK_${hash}`;
}

function isValidCodeCandidate(token, requireDigit = true, rawOriginal = '') {
  if (!token) return false;
  const upper = token.toUpperCase();
  if (upper.length < 4 || upper.length > 14) return false;
  if (STOP_WORDS.has(upper)) return false;
  if (NON_CODE_TOKEN_REGEX.test(upper)) return false;
  if (/^\d{4}$/.test(upper) && (upper.startsWith('19') || upper.startsWith('20'))) return false;
  if (!/^[A-Z0-9]+$/.test(upper)) return false;

  const hasLetter = /[A-Z]/.test(upper);
  const hasDigit = /\d/.test(upper);

  if (requireDigit) {
    return hasLetter && hasDigit;
  }
  // Purely alphabetic codes (e.g., 5-7 letter 1xBet codes) must appear uppercase in the tweet to avoid matching words like "below" or "today"
  if (hasLetter && !hasDigit) {
    const isAllCapsInTweet = rawOriginal && rawOriginal === upper;
    return isAllCapsInTweet && upper.length >= 5 && upper.length <= 7;
  }
  return (hasLetter && hasDigit) || (/^\d{6,9}$/.test(upper));
}

/**
 * Analyzes a tweet and returns an array of recognized booking codes.
 * Each item: { code, bookmaker, odds, confidence, matchReason }
 */
export function recognizeBookingCodes(tweetText, options = {}) {
  if (!tweetText || typeof tweetText !== 'string') return [];

  const defaultBookmaker = options.defaultBookmaker || 'General';
  const cleanedText = tweetText.replace(/\u200B/g, ' ').trim();
  const bookmaker = detectBookmaker(cleanedText, defaultBookmaker);
  const odds = extractOdds(cleanedText);

  const foundMap = new Map();

  const addCandidate = (rawCode, confidence, matchReason, extra = {}) => {
    const code = rawCode.toUpperCase();
    if (!foundMap.has(code)) {
      foundMap.set(code, {
        code,
        bookmaker: extra.bookmaker || bookmaker,
        odds: extra.odds !== undefined ? extra.odds : odds,
        confidence,
        matchReason,
        sourceType: extra.sourceType || (options.isScreenshot ? 'screenshot' : 'text'),
        bookingUrl: extra.bookingUrl || ''
      });
    } else if (confidence === 'high') {
      const existing = foundMap.get(code);
      if (existing.sourceType !== 'link') {
        existing.confidence = 'high';
        existing.matchReason = matchReason;
      }
      if (extra.bookingUrl && !existing.bookingUrl) {
        existing.bookingUrl = extra.bookingUrl;
      }
    }
  };

  // 0. Direct placed-bet links (e.g. Stake bet-slip links like "103 Odds ▶️ https://stake.com/sports/home?iid=sport%3A...")
  const lines = cleanedText.split(/\r?\n/);
  const matchedLinkUrls = [];
  for (const line of lines) {
    if (REFERRAL_LINE_REGEX.test(line)) continue;
    const lineLinks = line.match(DIRECT_BET_LINK_REGEX) || [];
    for (const rawUrl of lineLinks) {
      const url = rawUrl.replace(/[.,;!?]+$/, '');
      if (!isDirectBetSlipUrl(url)) continue;
      matchedLinkUrls.push(rawUrl);
      const lineOdds = extractOdds(line);
      const lineBookmaker = detectBookmaker(url, bookmaker);
      const linkKey = buildLinkIdentifier(url);
      addCandidate(linkKey, 'high', 'Direct bet-slip link', {
        bookmaker: lineBookmaker,
        odds: lineOdds,
        sourceType: 'link',
        bookingUrl: url
      });
    }
  }

  // Filter out referral/promo code pairs and affiliate URLs before extracting text booking codes
  let textWithoutLinksAndReferrals = lines
    .filter((line) => !(REFERRAL_LINE_REGEX.test(line) && !/\b(?:booking\s*code|bet\s*code|slip\s*code|goka\s*code|sporty\s*code|odds)\b/i.test(line)))
    .join('\n')
    .replace(PROMO_PAIR_REGEX, ' ')
    .replace(AFFILIATE_URL_REGEX, ' ');

  for (const rawUrl of matchedLinkUrls) {
    textWithoutLinksAndReferrals = textWithoutLinksAndReferrals.split(rawUrl).join(' ');
  }

  // If this is purely a settled-win brag tweet (e.g. "4 Odds combo won ... ₦500k Paid Out") with no direct bet links, skip code extraction
  if (!options.isScreenshot && matchedLinkUrls.length === 0 && SETTLED_WIN_REGEX.test(cleanedText)) {
    return [];
  }

  const hasBettingContext = BETTING_CONTEXT_REGEX.test(textWithoutLinksAndReferrals);

  // 1. URL query parameter booking codes (e.g. shareCode=BC94K2LM, bookingNumber=6X8M4P2)
  const urlCodeRegex = /[?&](?:shareCode|bookingCode|bookingNumber|code|bc)=([A-Za-z0-9]{4,14})\b/gi;
  let m;
  while ((m = urlCodeRegex.exec(textWithoutLinksAndReferrals)) !== null) {
    if (isValidCodeCandidate(m[1], false, m[1])) {
      addCandidate(m[1], 'high', 'Extracted from bookmaker share URL');
    }
  }

  // 1b. Stake Bet ID format (e.g. "sport:284910294")
  const stakeBetRegex = /\b(sport:\d{6,14})\b/gi;
  while ((m = stakeBetRegex.exec(textWithoutLinksAndReferrals)) !== null) {
    addCandidate(m[1], 'high', options.isScreenshot ? 'Stake bet ID from screenshot' : 'Matched Stake bet ID');
  }

  // 2. Explicit labeled booking codes (excluding promo/referral/invite/bonus/affiliate codes)
  const explicitPatterns = [
    /(?<!\b(?:promo|referral|ref|invite|bonus|affiliate|partner|welcome|discount)\s+)(?:booking\s*code|book\s*code|bet\s*code|slip\s*code|load\s*code|share\s*code|ticket\s*(?:id|code)?|code)\s*(?:is|[:=\-–—👉👇➡️]|\s)+\s*([A-Za-z0-9]{4,14})\b/gi,
    /\b(?:sporty(?:bet)?|bet9ja|1xbet|msport|betking|betway|paripesa|22bet|melbet|betano|bangbet|goka)\s*(?:code|slip|ticket)?\s*[:=\-–—👉👇➡️]\s*([A-Za-z0-9]{4,14})\b/gi,
    /\bodds?\s*[:=\-–—👉👇➡️]+\s*([A-Za-z0-9]{5,12})\b/gi
  ];

  for (const re of explicitPatterns) {
    while ((m = re.exec(textWithoutLinksAndReferrals)) !== null) {
      if (isValidCodeCandidate(m[1], false, m[1])) {
        addCandidate(m[1], 'high', 'Matched explicit booking code label');
      }
    }
  }

  // 3. Contextual alphanumeric token fallback (only when tweet clearly has sports betting context)
  if (hasBettingContext) {
    // Remove URLs, @mentions, #hashtags before scanning standalone tokens
    const stripped = textWithoutLinksAndReferrals
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/t\.me\/\S+/gi, ' ')
      .replace(/@[A-Za-z0-9_]+/g, ' ')
      .replace(/#[A-Za-z0-9_]+/g, ' ');

    const tokenRegex = /\b([A-Za-z0-9]{5,12})\b/g;
    while ((m = tokenRegex.exec(stripped)) !== null) {
      const token = m[1];
      // Require ALL-CAPS and both letters & digits for unlabelled tokens to filter out lowercase options (e.g. over1ars, over1335)
      if (token === token.toUpperCase() && isValidCodeCandidate(token, true, token)) {
        addCandidate(
          token,
          foundMap.size === 0 ? 'medium' : 'high',
          options.isScreenshot ? 'Extracted from betting slip screenshot' : 'Alphanumeric slip code in betting tweet'
        );
      }
    }
  }

  // 4. Standalone code-only tweets (e.g. "THY34FF", "THY34FF 🔥", or "THY34FF\n6X8M4P2")
  if (foundMap.size === 0) {
    const stripped = textWithoutLinksAndReferrals
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/t\.me\/\S+/gi, ' ')
      .replace(/@[A-Za-z0-9_]+/g, ' ')
      .replace(/#[A-Za-z0-9_]+/g, ' ');

    // Split into alphanumeric word tokens (ignoring emojis/punctuation)
    const words = stripped.match(/[A-Za-z0-9]+/g) || [];
    if (words.length >= 1 && words.length <= 3) {
      for (const word of words) {
        const isAllCaps = word === word.toUpperCase();
        if (
          isAllCaps &&
          word.length >= 5 &&
          word.length <= 12 &&
          isValidCodeCandidate(word, true, word) &&
          !/^(?:U\d{2}|O\d{2}|H\d|A\d|1X2|HTFT|FT\d+|Q\d)$/i.test(word)
        ) {
          addCandidate(word, 'high', 'Standalone code-only tweet');
        }
      }
    }
  }

  return Array.from(foundMap.values());
}
