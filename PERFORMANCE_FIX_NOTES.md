# Speed fix without touching ISR (no new ISR writes)

No `revalidate`, `revalidatePath`, cache headers or dynamic APIs were changed.
All fixes are client-side loading behaviour + one middleware tweak.

## Causes found (from DebugBear: FCP 0.9s, LCP 3.7s, 5.39 MB)
1. Homepage renders a desktop tree AND a mobile tree and hides one with
   `display:none`. Desktop card `<img>` tags had no `loading="lazy"`, so phones
   downloaded every hidden desktop image (biggest part of the 5.39 MB).
2. Mobile hero poster (the LCP image) was lazy with no fetch priority.
3. `RealGamesSync` (root layout) downloaded EVERY game from Supabase in the
   browser on every first page view, competing with the LCP image.
4. `MobileTemplateRenderer` was a client component, so the full games array was
   serialised into the page HTML as props.
5. Middleware ran access-rules + redirects Supabase reads sequentially (cold TTFB).

## Changes
- All card images: `loading="lazy" decoding="async"` (hidden-tree images are no longer fetched).
- LCP candidates (first Top Picks banner on desktop, first mobile section hero): `fetchPriority="high"`.
- `real-games-client.ts`: categories + pins load immediately (tiny); games list
  loads on browser idle (`warmGamesWhenIdle`), on search focus, on Random click,
  or when a page that needs it mounts (`ensureGamesLoaded`).
- `MobileTemplateRenderer`: now a server component; only each section's games reach the client.
- `middleware.ts`: access control and redirect lookups run in parallel.

## Still recommended (no code, biggest remaining win)
Cover images are full-size originals. Re-upload/convert covers to WebP at
~640px wide (landscape) / ~320px (square). Check Admin -> Cache -> Preloading:
link prefetch = hover (not eager), speculative loading = off or prefetch/conservative.
