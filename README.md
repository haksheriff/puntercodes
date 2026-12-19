# SlipRadar — Sports Bet Booking Code Scraper

A full-stack web application that scans selected punters' Twitter/X accounts, recognizes tweets containing sports betting booking codes, and gives you a daily desk to copy active codes and manage a **Favourite Punters** menu.

## Features

- **Twitter / X Scraper Pipeline** (`server/scraper.js`):
  - For a paid timeline fallback after X API v2, set `BLIPBIRD_API_KEY` on the server and restart. One page per lookup costs $0.15 per 1,000 posts returned, before local filtering. This replaces the retired TwitterAPI.io step only. Leave its old settings field alone and remove the new variable to revert.
  - Supports **X API v2** (optional Bearer Token in Scraper Settings), **X Syndication public timelines**, and **Nitter RSS mirrors** with automatic fallback.
  - Includes a **Paste Tweets** manual ingestion modal per punter as a reliable fallback.
- **Booking Code Recognition Engine** (`server/codeRecognizer.js`):
  - Detects explicit booking code labels (`Booking code:`, `Code:`, `Load code:`, `SportyBet:`, etc.), bookmaker share URLs (`shareCode=`, `bookingNumber=`), and contextual alphanumeric slip codes.
  - Identifies bookmakers (`SportyBet`, `Bet9ja`, `1xBet`, `MSport`, `BetKing`, `Betway`, `Paripesa`, `22Bet`, `Melbet`, `Betano`, `BangBet`, `Stake`) and odds mentions while filtering out non-code tweets.
- **Favourite Punters Menu**:
  - Dedicated sidebar menu listing starred punters, their daily code counts, and one-click filtering (`All Favourites Feed` or individual punters).
- **Daily Copy Desk**:
  - Filter by `Today`, `Last 24h`, `7 Days`, or `All`, switch between **By Punter** and **List** views, one-click **Copy Code** with copy-count tracking, and **Copy All** visible codes.
- **SQLite Persistence** (`server/db.js`):
  - Stores punters, favourites, recognized booking codes, copy counts, and tweet scan logs in `data/slipradar.sqlite`.

## Running Locally

```bash
npm install
npm run build
npm start
```

Then open `http://localhost:3001`.

For development with Vite hot-reload:
- Terminal 1: `npm run dev` (API on port `3001`)
- Terminal 2: `npm run dev:client` (Vite UI on port `5173`)

## Running Tests

```bash
npm test
```
