# TTS App (Trust Tiger Solutions)

Owner: Sher Khan. Dyslexic + ADHD: reply short, plain English, one step at a time, no jargon.

## Structure
- `app/` → Cloudflare Worker **tts-app** (static files in `app/public/`). URL: tts-app.trusttigersolutions.workers.dev
- `api/` → Cloudflare Worker **tts-api** (`api/worker.js`): password check (header x-tts-key), Notion bridge, Google Routes. Secrets live in Cloudflare only: APP_PASSWORD, NOTION_KEY, GMAPS_KEY. Never put keys in code.
- Pushing to `main` deploys both workers automatically (Cloudflare Workers Builds, root dirs `app` and `api`).

## How the app works
- `app/public/index.html` is the same app as the Claude artifact "ttsAppv3" (backup copy). `cf-shim.js` replaces Claude's connectors: it sends Notion calls to tts-api `/api/mcp` and routes to `/api/route`.
- Notion is the source of truth (Tiger HQ → TTS JOBS data source b6deee5b-2efb-4431-8453-f54c1a06eb9c, TTS QUOTES).
- Gmail/Calendar are not available on Cloudflare yet (they run through Claude chat).

## Rules
- Keep changes small. Test logic with node before pushing.
- When the app changes here, tell Sher the Claude artifact copy may need the same change.
