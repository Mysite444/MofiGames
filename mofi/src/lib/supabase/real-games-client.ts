"use client";

import { useSyncExternalStore } from "react";
import { createClient } from "./client";
import { mapDbGameRow, mapDbCategoryRow, GAME_LIST_COLUMNS, type DbGameRow, type DbCategoryRow } from "../games-mapping";
import { getCategoryBySlug, mergeCategoryWithDb } from "../categories";
import type { Game, Category } from "../types";

// Client-side counterpart to games-server.ts. Server Components can just
// `await` a Supabase query, but plain client components can't do that
// mid-render — so real games/categories are fetched once into a module-
// level cache here, and every component that needs them subscribes via
// useSyncExternalStore, re-rendering automatically the moment the cache
// populates (usually near-instant — one lightweight query) or updates.
//
// Mobile menu game IDs are fetched in the same round-trip so the
// MobileDrawer never flashes between the static fallback and the
// DB-configured list.

let games: Game[] = [];
let categories: Category[] = [];
let mobilePinIds: string[] = [];
// `ready`      — categories + mobile pins have loaded (tiny queries; needed
//                by the nav, category chips and every card's category colours).
// `gamesReady` — the full light games list has loaded (only needed by
//                search, random-game, favourites, recently-played, profile).
let ready = false;
let gamesReady = false;
let gamesError = false;
let loadStarted = false;
let gamesLoadStarted = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  ensureLoaded();
  return () => listeners.delete(listener);
}

/** Base URL of the Vercel Blob store uploaded game builds live in — see
 * NEXT_PUBLIC_BLOB_BASE_URL in .env.example. Only used to turn
 * storage_path back into a playable URL (client counterpart of
 * blobBaseUrl() in games-server.ts). */
function gameFilesBaseUrl() {
  return process.env.NEXT_PUBLIC_BLOB_BASE_URL!;
}

/**
 * PERFORMANCE: this used to download EVERY published game (50+ columns each)
 * on every first page view, in the browser, in parallel with the page's own
 * images/JS — competing for bandwidth exactly while the LCP image was
 * loading. The homepage itself is server-rendered with its games already, so
 * the browser only needs the small categories + pins tables up front; the
 * big games list is now fetched lazily (idle time, search focus, or the
 * first click that actually needs it) via ensureGamesLoaded().
 */
function ensureLoaded() {
  if (loadStarted) return;
  loadStarted = true;

  const supabase = createClient();

  Promise.all([
    supabase.from("categories").select("*"),
    // Mobile menu pins are publicly readable (RLS policy) — same request
    // batch so MobileDrawer sees the correct list on first render, no
    // separate loading state needed.
    supabase
      .from("mobile_menu_games")
      .select("game_id")
      .order("position", { ascending: true }),
  ]).then(([categoriesRes, mobileRes]) => {
    categories = (categoriesRes.data ?? []).map((row) => mapDbCategoryRow(row as DbCategoryRow));
    mobilePinIds = (mobileRes.data ?? []).map((r) => r.game_id as string);
    ready = true;
    notify();
  }).catch((err) => {
    // A genuine network failure rejects the whole Promise.all rather than
    // resolving with a per-query `error` field — without this catch,
    // `ready` never flips to true. See the retry note below.
    console.error("[real-games-client] Failed to load categories:", err);
    ready = true;
    notify();

    // Retry once after a short delay so a visitor who loaded the page
    // during a brief outage isn't stuck with an empty list for the rest
    // of their client-side session.
    setTimeout(() => {
      loadStarted = false;
      if (listeners.size > 0) ensureLoaded();
    }, 30_000);
  });
}

let gamesPromise: Promise<Game[]> | null = null;

/** Loads the full (light-column) games list once. Safe to call repeatedly;
 * resolves with the cached list. Never rejects. */
export function ensureGamesLoaded(): Promise<Game[]> {
  if (gamesPromise) return gamesPromise;
  gamesLoadStarted = true;
  if (gamesError) {
    gamesError = false;
    gamesReady = false;
    notify();
  }

  const supabase = createClient();
  gamesPromise = Promise.resolve(
    supabase
      .from("games")
      .select(GAME_LIST_COLUMNS)
      .eq("is_published", true)
      .eq("visibility", "public")
      .order("created_at", { ascending: false })
  )
    .then((res) => {
      // Supabase reports query errors here instead of rejecting.
      if (res.error) throw res.error;
      games = (res.data ?? []).map((row) =>
        mapDbGameRow(row as unknown as DbGameRow, gameFilesBaseUrl())
      );
      gamesReady = true;
      notify();
      return games;
    })
    .catch((err) => {
      console.error("[real-games-client] Failed to load games:", err);
      gamesReady = true;
      gamesError = true;
      gamesLoadStarted = false;
      gamesPromise = null; // allow a later retry
      notify();
      return games;
    });
  return gamesPromise;
}

/** Warm the games list when the browser is idle, so search / random /
 * favourites feel instant without ever blocking first paint or LCP. */
export function warmGamesWhenIdle(timeoutMs = 5000) {
  if (typeof window === "undefined" || gamesLoadStarted) return;
  const run = () => void ensureGamesLoaded();
  const ric = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (ric) ric(run, { timeout: timeoutMs });
  else setTimeout(run, 2500);
}

function getGamesSnapshot() { return games; }
function getCategoriesSnapshot() { return categories; }
function getMobilePinIdsSnapshot() { return mobilePinIds; }
function getReadySnapshot() { return ready; }
function getGamesReadySnapshot() { return gamesReady; }
function getGamesErrorSnapshot() { return gamesError; }

// Stable, module-level constants for the SSR/pre-hydration snapshot.
// useSyncExternalStore compares getServerSnapshot's return value by
// reference on every render; returning new arrays each time trips
// React's "getServerSnapshot should be cached" infinite-loop warning.
const EMPTY_GAMES: Game[] = [];
const EMPTY_CATEGORIES: Category[] = [];
const EMPTY_PINS: string[] = [];
function getServerGamesSnapshot() { return EMPTY_GAMES; }
function getServerCategoriesSnapshot() { return EMPTY_CATEGORIES; }
function getServerMobilePinIdsSnapshot() { return EMPTY_PINS; }
function getServerReadySnapshot() { return false; }
function getServerGamesReadySnapshot() { return false; }

/** Reactive access to real games / categories / mobile-menu pins —
 * re-renders the calling component once the initial fetch completes.
 * `ready` is false only for the brief window before the first load
 * resolves (or if there simply aren't any real games yet).
 * `mobilePinIds` — ordered UUIDs of games pinned in Admin → Homepage →
 * Mobile Menu. Empty array means "fall back to the top real games by
 * plays" — see MobileDrawer.tsx. */
export function useRealGames(): {
  games: Game[];
  categories: Category[];
  mobilePinIds: string[];
  ready: boolean;
  /** True once the (lazily loaded) full games list is available. */
  gamesReady: boolean;
  /** True if the last games list request failed. */
  gamesError: boolean;
} {
  const games = useSyncExternalStore(subscribe, getGamesSnapshot, getServerGamesSnapshot);
  const categories = useSyncExternalStore(subscribe, getCategoriesSnapshot, getServerCategoriesSnapshot);
  const pins = useSyncExternalStore(subscribe, getMobilePinIdsSnapshot, getServerMobilePinIdsSnapshot);
  const readyState = useSyncExternalStore(subscribe, getReadySnapshot, getServerReadySnapshot);
  const gamesReadyState = useSyncExternalStore(subscribe, getGamesReadySnapshot, getServerGamesReadySnapshot);
  const gamesErrorState = useSyncExternalStore(subscribe, getGamesErrorSnapshot, getServerGamesReadySnapshot);
  return { games, categories, mobilePinIds: pins, ready: readyState, gamesReady: gamesReadyState, gamesError: gamesErrorState };
}

/** Kicks off the small categories/pins load only (no games list). */
export function getRealGamesSnapshotLite(): void {
  ensureLoaded();
}

/** Non-reactive snapshot — for one-off reads (e.g. inside an event
 * handler) where subscribing to updates isn't needed. */
export function getRealGamesSnapshot(): Game[] {
  ensureLoaded();
  void ensureGamesLoaded();
  return games;
}

/**
 * Resolves a single category by slug, preferring the live DB row over the
 * hardcoded static fallback so admin edits (name, icon, colors, SEO …) are
 * reflected immediately in every client-side game card and banner.
 *
 * Safe to call in any "use client" component — reads from the same
 * module-level store as useRealGames() with zero extra network requests.
 */
export function useMergedCategoryBySlug(slug: string): Category | undefined {
  const { categories: dbCategories } = useRealGames();
  const staticCat = getCategoryBySlug(slug);
  const dbCat = dbCategories.find((c) => c.slug === slug);
  if (!staticCat && !dbCat) return undefined;
  if (!staticCat) return dbCat;
  return mergeCategoryWithDb(staticCat, dbCat);
}
