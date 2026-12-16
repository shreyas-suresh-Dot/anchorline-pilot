# Anchorline Capital - News-Driven Pilot

Autonomous paper-trading pilot (Alpaca **paper** account only). Learning exercise, not investment advice.

## How it works
- **Schedule** (Supabase `pg_cron` -> `GET /api/cron?job=...` on Vercel, secret-protected), all times UTC (US market 14:30-21:00 in December):
  - `scan` 14:32, 15:30, 16:45, 18:00, 19:15 Mon-Fri - reconcile fills, run exits, read news, buy.
  - `close` 20:25 Mon-Fri - on the last pilot day sells everything still open.
  - `inbox` every 10 min - reads the mailbox, applies instructions from the investment head, replies.
  - `report` 14:00 Mon-Fri (7:30 pm IST, before the open) - evening email report, quiet days included. `final` after the last close.
- **News**: Alpaca News API (Benzinga etc.) and SEC EDGAR 8-K feed. Gemini picks events that are specific and material; code enforces every limit.
- **Hard limits** (`lib/rules.js`): <=10% of portfolio in one stock (sized to <=9.5%), every position sold within 3 trading days, >=5% cash reserve, long-only, no trade without a written reason + news link. Emails can tighten or adjust rules but never break these.
- **Learning**: each closed trade updates the trust weight of its news source (`lib/engine.js`); weights scale future confidence and sizing.
- **Email commands**: mail from the allow-listed pilot address (`ALLOWED_SENDERS`, default `squad_1@pg27.mesaschool.co`) received after go-live is parsed into structured rule changes (position size, hold days, pause, flatten, blocked tickers/sources, free-text standing instructions), applied within the hard limits, and acknowledged by reply. The mailbox is opened read-only; no other mail is touched.
- **Test jobs**: `job=dryscan` (news + model, no orders, nothing stored) and `job=preview` (build the report, don't send).
- **Dashboard** (`public/index.html`, data from `api/data.js`): Karthik (everything + daily cost), a client family view (share of portfolio, 14 families), Mr Anand (summary).
- **Storage**: Supabase table `al_docs` behind secret-checked functions (`sql/schema.sql`).

## Config (Vercel env vars)
`ALPACA_KEY`, `ALPACA_SECRET`, `GEMINI_API_KEY`, `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `DB_SECRET`, `CRON_SECRET`, `REPORT_TO`, optional `GEMINI_MODEL`.
