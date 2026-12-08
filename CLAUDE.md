# TTS App (Trust Tiger Solutions)

Owner: Sher Khan. Dyslexic + ADHD: reply short, plain English, one step at a time, no jargon.

## Key facts
- The app is called "TTS App". Never use "ttsAppv3" or "v3".
- Repo: tts-app. Live on Cloudflare at tts-app.trusttigersolutions.workers.dev, with the engine in the "tts-api" Worker.
- Data lives in Notion (TTS JOBS database). Notion is the source of truth.
- All app changes are made here and go live through Cloudflare. There is no other copy of the app.

## Structure
- `app/` → Cloudflare Worker **tts-app** (static files in `app/public/`).
- `api/` → Cloudflare Worker **tts-api** (`api/worker.js`): password check (header x-tts-key), Notion bridge, Google Routes. Secrets live in Cloudflare only: APP_PASSWORD, NOTION_KEY, GMAPS_KEY. Never put keys in code.
- Pushing to `main` deploys both workers automatically (Cloudflare Workers Builds, root dirs `app` and `api`).
- Deploy gotcha: if a commit was pushed to another branch first, Cloudflare builds it as a preview and it fails ("root directory not found"). Make the final commit directly on `main` so it gets a live build.

## How the app works
- `app/public/index.html` is the app. `cf-shim.js` sends Notion calls to tts-api `/api/mcp` and routes to `/api/route`.
- Notion: Tiger HQ → TTS JOBS data source b6deee5b-2efb-4431-8453-f54c1a06eb9c, TTS QUOTES.
- Gmail/Calendar are not available on Cloudflare yet (they run through Claude chat).

## Old names kept on purpose (do not change)
- Browser storage key `tts-app-live` (changing it wipes saved data on phones).

## Rules
- Keep changes small. Test logic with node before pushing.

## Messages tab
- The Drafts box shows for any job with a `#TTS-DRAFT` block in Notion (not only Leads).
- The Messages tab shows "Loaded from Notion at HH:MM" or "Couldn't load: <reason>". If drafts are missing, read that line first.
- One draft box under the thread. "Open in WhatsApp" adds the message to the thread (#TTS-WA) and relabels the Notion block #TTS-DRAFT -> #TTS-SENT <time>. Nothing is ever sent automatically.
- Pasting copied WhatsApp messages into the box adds them to the thread straight away (duplicates skipped).
