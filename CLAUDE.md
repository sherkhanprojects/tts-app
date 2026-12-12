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
- Job title shows on the Job tab only.
- Grey line top right: "Synced HH:MM · Tu 9 Dec" (tap to reload). Errors show in red: "Couldn't load from Notion: <reason>". If drafts are missing, read that line first.
- Two sub-tabs: **Draft** (first) and **Thread**.
- Draft tab has ONE box. If there is a draft (#TTS-DRAFT in Notion, or the standard intro for a new lead), it shows in the box and can be edited. "Open in WhatsApp" adds the (edited) text to the thread (#TTS-WA) and relabels #TTS-DRAFT -> #TTS-SENT <time>; the box then empties. Nothing is ever sent automatically.
- Pasting (or typing) WhatsApp-format lines (e.g. `[12/12/2026, 10:15] Name: text` or `[12/12, 10:15] Name: text`) into the box shows just those lines and turns the button into **Save to thread**. Nothing saves until it is tapped. It adds them to #TTS-WA (same format, duplicates skipped, block created at the page end if missing), opens the Thread tab, and clears the box. The draft is kept safe meanwhile and #TTS-DRAFT is not edited, except: if Sher's exact draft text is in the pasted chat, it is relabelled #TTS-SENT.
- Messages from Sher / Trust Tiger Solutions / "You" / 07867 745452 count as sent by Sher.
- Emptying the draft box and leaving it empty for 3 seconds deletes the draft: #TTS-DRAFT -> #TTS-DELETED <time> (a copy stays on the page). A deleted draft is not replaced by the standard intro.
