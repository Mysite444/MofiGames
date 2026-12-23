"use client";

import { useEffect } from "react";
import { useRealGames, ensureGamesLoaded } from "./supabase/real-games-client";
import type { Game, Category } from "./types";

// Client components (search, random game button, favorites/recently-played
// lists, etc.) read real games/categories from Supabase via useRealGames().
// These hooks give them a convenient shape, falling back to the static
// built-in genre taxonomy (lib/categories.ts) only for categories — that
// list is real site structure, not placeholder data, and is always
// available even before any DB category rows exist.

/** `enabled=false` skips triggering the (lazy) full games download — used
 * by widgets that only need it once the visitor has interacted/has data. */
export function useMergedGames(enabled = true): { games: Game[]; categories: Category[]; ready: boolean; error: boolean } {
  const { games: realGames, categories: realCategories, ready, gamesReady, gamesError } = useRealGames();
  useEffect(() => {
    if (enabled) void ensureGamesLoaded();
  }, [enabled]);
  // `ready` for list consumers means "the games list itself is loaded".
  return { games: realGames, categories: realCategories, ready: ready && gamesReady, error: gamesError };
}

export function useGamesByCategory(categorySlug: string): Game[] {
  const { games: realGames } = useRealGames();
  useEffect(() => {
    void ensureGamesLoaded();
  }, []);
  return realGames.filter((g) => g.categorySlug === categorySlug);
}
