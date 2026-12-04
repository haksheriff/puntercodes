import test from 'node:test';
import assert from 'node:assert/strict';
import { recognizeBookingCodes } from '../server/codeRecognizer.js';
import { parseSyndicationHtml, parseNitterRss } from '../server/scraper.js';

test('recognizes explicit SportyBet booking code and odds', () => {
  const res = recognizeBookingCodes(
    'UCL Midweek 6.45 Odds 🔥\nBooking code: BC94K2LM\nSportyBet — play responsibly ✅'
  );
  assert.equal(res.length, 1);
  assert.equal(res[0].code, 'BC94K2LM');
  assert.equal(res[0].bookmaker, 'SportyBet');
  assert.equal(res[0].odds, '6.45');
  assert.equal(res[0].confidence, 'high');
});

test('recognizes Bet9ja booking code with newline/emoji and ignores ordinary words like below', () => {
  const res = recognizeBookingCodes(
    'Bet9ja 12.80 Odds Rollover!\nBooking code below 👇\n6X8M4P2'
  );
  assert.equal(res.length, 1);
  assert.equal(res[0].code, '6X8M4P2');
  assert.equal(res[0].bookmaker, 'Bet9ja');
  assert.equal(res[0].odds, '12.80');
});

test('recognizes share URL code parameter', () => {
  const res = recognizeBookingCodes(
    'Load tonight slip fast 👉 https://www.sportybet.com/ng/m/sport/share?shareCode=E7T3X9P'
  );
  assert.equal(res.length, 1);
  assert.equal(res[0].code, 'E7T3X9P');
  assert.equal(res[0].bookmaker, 'SportyBet');
});

test('ignores regular non-booking tweets and years', () => {
  const res = recognizeBookingCodes(
    'Good morning fam! Wishing everyone green slips in 2026. Remember to stake responsibly #UCL @Arsenal'
  );
  assert.equal(res.length, 0);
});

test('recognizes standalone code-only tweets without any message', () => {
  const single = recognizeBookingCodes('THY34FF', { defaultBookmaker: 'SportyBet' });
  assert.equal(single.length, 1);
  assert.equal(single[0].code, 'THY34FF');
  assert.equal(single[0].bookmaker, 'SportyBet');
  assert.equal(single[0].confidence, 'high');

  const withEmoji = recognizeBookingCodes('THY34FF 🔥\n6X8M4P2');
  assert.equal(withEmoji.length, 2);
  assert.deepEqual(
    withEmoji.map((r) => r.code),
    ['THY34FF', '6X8M4P2']
  );

  // Should not match lowercase/mixed-case non-code words with digits in short tweets
  const nonCode = recognizeBookingCodes('iphone15pro broke');
  assert.equal(nonCode.length, 0);
});

test('parses X syndication __NEXT_DATA__ timeline HTML', () => {
  const mockData = {
    props: {
      pageProps: {
        timeline: {
          entries: [
            {
              content: {
                tweet: {
                  id_str: '18889990001',
                  full_text: '1xBet 4.20 odds Load code: X9K4B',
                  created_at: '2026-12-01T10:00:00.000Z',
                  user: { name: 'Tipster Ace', description: 'Daily slips' }
                }
              }
            }
          ]
        }
      }
    }
  };
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(mockData)}</script></html>`;
  const parsed = parseSyndicationHtml(html, 'tipster_ace');
  assert.equal(parsed.tweets.length, 1);
  assert.equal(parsed.tweets[0].id, '18889990001');
  assert.equal(parsed.profile.displayName, 'Tipster Ace');
});

test('parses Nitter RSS feed XML', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel><title>Pro Punter / @pro_punter</title>
    <image><url>https://pbs.twimg.com/profile_images/12345/avatar_400x400.jpg</url></image>
    <item>
      <title>SportyBet code: M4N9Q2</title>
      <description><![CDATA[<p>SportyBet 3.50 odds code: M4N9Q2</p>]]></description>
      <pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate>
      <link>https://nitter.net/pro_punter/status/99112233</link>
    </item>
  </channel></rss>`;
  const parsed = parseNitterRss(xml, 'pro_punter');
  assert.equal(parsed.tweets.length, 1);
  assert.equal(parsed.tweets[0].id, '99112233');
  assert.equal(parsed.profile.avatarUrl, 'https://pbs.twimg.com/profile_images/12345/avatar_400x400.jpg');
  assert.match(parsed.tweets[0].text, /M4N9Q2/);
});

test('recognizes SportyBet, Stake, and 1xBet codes from screenshot OCR text', () => {
  const sportyOcr = recognizeBookingCodes(
    `[v] Bet Successful
Total Stake 1,000.00
Free Bet Gift -1,000.00
Potential Win 1,152,902.76
Reward Progress View
Open Bets View
HRCL04 © < @ View
Custom Code © Assign code`,
    { isScreenshot: true }
  );
  assert.equal(sportyOcr.length, 1);
  assert.equal(sportyOcr[0].code, 'HRCL04');
  assert.equal(sportyOcr[0].bookmaker, 'SportyBet');

  const stakeOcr = recognizeBookingCodes(
    `Bet Slip
Multi
Total Odds 14.50
Est. Payout $1,450.00
Bet ID sport:284910294`,
    { isScreenshot: true }
  );
  assert.equal(stakeOcr.length, 1);
  assert.equal(stakeOcr[0].code, 'SPORT:284910294');
  assert.equal(stakeOcr[0].bookmaker, 'Stake');

  const oneXBetOcr = recognizeBookingCodes(
    `Save/Load
Bet slip
Booking code: 7K3M9
Total Odds: 5.20`,
    { isScreenshot: true }
  );
  assert.equal(oneXBetOcr.length, 1);
  assert.equal(oneXBetOcr[0].code, '7K3M9');
  assert.equal(oneXBetOcr[0].bookmaker, '1xBet');
});

test('recognizes real Ekitipikin RSS tweets with <br> newlines, all-letter odds:CODE, and Goka numeric codes', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel><title>Mayor Of Ekiti / @Ekitipikin</title>
    <item>
      <title>RT by @Ekitipikin: 8k odds : YTJA5H 4k odds : RUQRPF NCAA</title>
      <description><![CDATA[<p>8k odds : YTJA5H<br><br>4k odds : RUQRPF<br><br>NCAA 🏀🔥</p>]]></description>
      <pubDate>Tue, 01 Dec 2026 17:18:56 GMT</pubDate>
      <link>https://nitter.kareem.one/KakiJunior1/status/2127814719390269942#m</link>
    </item>
  </channel></rss>`;
  const parsed = parseNitterRss(xml, 'Ekitipikin', 'https://nitter.kareem.one');
  assert.equal(parsed.profile.displayName, 'Mayor Of Ekiti');
  assert.equal(parsed.tweets[0].url, 'https://x.com/KakiJunior1/status/2127814719390269942');

  const multi = recognizeBookingCodes(parsed.tweets[0].text);
  assert.deepEqual(
    multi.map((r) => r.code),
    ['YTJA5H', 'RUQRPF']
  );

  const goka = recognizeBookingCodes(
    '110 odds tennis 🎾 on GOKA Code : 26170559 Play under DIGITAIN Register https://goka.ng/join?aff=11933'
  );
  assert.equal(goka.length, 1);
  assert.equal(goka[0].code, '26170559');
  assert.equal(goka[0].bookmaker, 'Goka');

  // Reject time durations like 5MINS / 24HRS while keeping actual Paripesa code 9AZVV
  const paripesa = recognizeBookingCodes(
    'Paripesa 20 odds starting in 5mins! Booking code: 9AZVV'
  );
  assert.deepEqual(
    paripesa.map((r) => r.code),
    ['9AZVV']
  );
});

test('extracts multiple direct Stake bet-slip links with per-line odds and ignores referral promo codes & quotes', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel><title>GREEN TIPS / @GreenTips01</title>
    <item>
      <title>4 Odds combo won ₦500k Paid Out Use Promo Code:STYCOON</title>
      <description><![CDATA[<p>4 Odds combo won <br>₦500k Paid Out<br>Use Promo Code:STYCOON</p><blockquote><p>128 Odds ▶️<a href="https://stake.com/sports/home?iid=sport%3A999111222&source=link_shared&modal=bet">stake.com/sports/home?iid=sp…</a></p></blockquote>]]></description>
      <pubDate>Tue, 01 Dec 2026 20:33:09 GMT</pubDate>
      <link>http://nitter.mizuki.st/GreenTips01/status/2127863593760596100#m</link>
    </item>
    <item>
      <title>COMBO GAMES on STAKE</title>
      <description><![CDATA[<p>🎁 COMBO GAMES on STAKE<br>103 Odds ▶️<a href="https://stake.com/sports/home?iid=sport%3A703426549&source=link_shared&modal=bet">stake.com/sports/home?iid=sp…</a><br>6 Odds ▶️<a href="https://stake.com/sports/home?iid=sport%3A703426773&source=link_shared&modal=bet">stake.com/sports/home?iid=sp…</a><br>1⃣REGISTER A STAKE ACCOUNT VIA LINK<br><a href="http://stake.com/?c=STYCOON">stake.com/?c=STYCOON</a><br>2⃣USE PROMO CODE: STYCOON to win $1,000</p>]]></description>
      <pubDate>Tue, 01 Dec 2026 15:47:02 GMT</pubDate>
      <link>http://nitter.mizuki.st/GreenTips01/status/2127791589573476782#m</link>
    </item>
  </channel></rss>`;

  const parsed = parseNitterRss(xml, 'GreenTips01', 'https://nitter.mizuki.st');
  assert.equal(parsed.tweets.length, 2);

  // Quote tweet + promo code + win brag produces 0 booking codes
  const quoteCodes = recognizeBookingCodes(parsed.tweets[0].text);
  assert.equal(quoteCodes.length, 0);

  // Direct Stake links tweet produces 2 clickable links (103 odds & 6 odds) and excludes STYCOON referral code
  const linkCodes = recognizeBookingCodes(parsed.tweets[1].text);
  assert.equal(linkCodes.length, 2);
  assert.equal(linkCodes[0].sourceType, 'link');
  assert.equal(linkCodes[0].bookmaker, 'Stake');
  assert.equal(linkCodes[0].odds, '103');
  assert.equal(
    linkCodes[0].bookingUrl,
    'https://stake.com/sports/home?iid=sport%3A703426549&source=link_shared&modal=bet'
  );
  assert.equal(linkCodes[1].odds, '6');
  assert.equal(
    linkCodes[1].bookingUrl,
    'https://stake.com/sports/home?iid=sport%3A703426773&source=link_shared&modal=bet'
  );
});

test('ignores OVER/UNDER betting options from screenshots and preserves K5QDGD without quoted code', () => {
  const ocrNoise = recognizeBookingCodes(
    `Stake 10000
Payout 797697
@ over1ars 1.83
Over/Under (incl. overtime) 141.5
@ over1335 1.02
OVER1AZS 1.40`,
    { isScreenshot: true }
  );
  assert.equal(ocrNoise.length, 0);

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel><title>Bahdross / @39kousin</title>
    <item>
      <title>K5QDGD</title>
      <description><![CDATA[<p>K5QDGD</p><blockquote><p>Code - M04CZH<br>Odds - 35.7k</p></blockquote>]]></description>
      <pubDate>Tue, 01 Dec 2026 20:00:00 GMT</pubDate>
      <link>http://nitter.mizuki.st/UtdUtdplus13586/status/2127854600640205098#m</link>
    </item>
  </channel></rss>`;
  const parsed = parseNitterRss(rssXml, '39kousin', 'https://nitter.mizuki.st');
  const extracted = recognizeBookingCodes(parsed.tweets[0].text);
  assert.deepEqual(
    extracted.map((r) => r.code),
    ['K5QDGD']
  );
});
