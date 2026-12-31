# DJ’s JOBS

Management app for Turo cars, private rides with partner drivers, and Uber driving.

- `src/app` screens (React), `src/server` API (Cloudflare Worker), `src/shared.ts` types and money rules used by both
- `migrations` database (Cloudflare D1, SQLite)
- `public/_headers` security headers for the static files

## Features

- Dashboard with money in and out per business, month by month
- Cars with monthly payment and insurance posted automatically on the due day
- Rides sent to drivers by text message or WhatsApp, ready written; typing a returning client's name copies the last ride
- Search of past clients in a Google calendar (read only)
- Home screen with one chart per job and a total; tapping a chart opens its details
- Private rides driven by a partner or by an administrator, with fuel, tolls and tips
- Daily reminder to write down the day's income and expenses, at the hour each administrator picks
- Push notifications: drivers are told about new, changed and cancelled rides; admins about answers
- Separate admin and driver access, temporary passwords, recovery codes
- Optional sign-in with Google, linked by each person from inside the app
- English and Portuguese, light and dark, installable on the phone's home screen

## Built with

React 19, TypeScript, Vite, TanStack Query, Zod, plain CSS, Cloudflare Workers and D1 (SQLite).

## Run locally

    npm install
    echo "SETUP_HASH=<sha-256 of an activation code, uppercase without dashes>" > .dev.vars
    npm run build
    npx wrangler d1 migrations apply DB --local
    npx wrangler dev --port 8799

With the test activation code in `test/api.mjs`, `node test/api.mjs` checks the API and `node test/ui.mjs` drives the
screens (needs Playwright). Each needs a fresh local database; set `BASE` to use another port.

## Publish

    npx wrangler d1 create djs-jobs        # put the id in wrangler.jsonc
    npx wrangler d1 migrations apply DB --remote
    npx wrangler secret put SETUP_HASH
    node scripts/vapid.mjs | npx wrangler secret put VAPID_KEY   # turns on push notifications
    npx wrangler secret put GOOGLE_ID       # optional, with GOOGLE_SECRET: turns on sign-in with Google
    npx wrangler secret put GOOGLE_SECRET
    npm run deploy

For Google, create an OAuth client of type "Web application" with the redirect address
`https://<your address>/api/google/callback`. The app asks only for `openid email`.

The activation code creates the first administrator and stops working after that. Needs the Workers Paid plan:
password hashing uses more CPU time than the free plan allows.
