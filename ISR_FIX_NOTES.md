# ISR write quota fix (Vercel Hobby: 200K writes/month)

## Root causes found
1. `auto_cache_purge` job (seeded to run every 30 min) called `revalidatePath("/", "layout")` → every page on the site went stale each run → each re-rendered + re-written on next visit.
2. `auto_sitemap_update` ran every 15 min, revalidating 7 sitemap routes each time.
3. Pages revalidated on 60 s (homepage) / 300 s (all games, categories, tags, blog, listings) timers.
4. Scanner/bot URLs (/wp-login.php, /.env …) fell into the `[slug]` catch-all and could create cached 404 entries.

## Changes
- All page/route `revalidate` → **86400 (24 h)** (26 files). Admin saves still revalidate exact paths on demand, so edits appear instantly.
- `src/lib/cache-config.ts`: REVALIDATE.* = 24 h; new `API_CACHE_SECONDS` so `/api/v1/*` clients keep their 5-min cache.
- `src/lib/automation/infra-executors.ts`: Auto Cache Purge now purges listing pages only. Full-site purge only if job config `{"fullSite": true}`.
- `supabase/migrations/0080_reduce_isr_writes.sql`: **RUN THIS** in Supabase SQL editor — moves the 3 infra jobs to once a day (only if still on original schedule).
- `src/middleware.ts`: junk/scanner paths answered with a 404 directly in middleware (never reach ISR).

## Deploy checklist
1. Run `0080_reduce_isr_writes.sql` in Supabase.
2. Deploy. 3. Vercel → Usage → watch "ISR Writes" over the next days.
4. Admin → Automation: make sure Auto Cache Purge does NOT have `fullSite: true`.

## Still possible sources (not changed)
- Saving Site Identity runs a full-site layout revalidation (needed for favicon/logo; rare admin action).
- Each deploy re-renders pages on first request after build.

## Mobile slowness fix (added later)
Cause: on EVERY visit, every browser downloaded all published games with `select("*")` (~100 columns each, incl. full `content`, `instructions` and ~35 SEO columns) just to build menu/search. Listing pages also embedded those full rows in their HTML.
- `src/lib/games-mapping.ts`: new `GAME_LIST_COLUMNS` (light columns only).
- `src/lib/supabase/real-games-client.ts`: browser query now selects only those columns.
- `src/lib/games-server.ts`: new `getAllRealGamesLight()`; home, categories, latest/updated/popular, leaderboard and category pages use it. Game detail pages still load the full row. `/api/v1/games` unchanged.
Also check Admin → Cache → Preloading & Prefetching: avoid "eager" link prefetch / "prerender" speculative loading (heavy on phones, and each prefetch of a stale page can cost an ISR write).
