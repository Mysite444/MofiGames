"use client";

import { useEffect } from "react";
import { getRealGamesSnapshotLite, warmGamesWhenIdle } from "@/lib/supabase/real-games-client";

/** Renders nothing. Starts the small categories/pins fetch immediately and
 * defers the large games-list fetch to browser idle time, so neither
 * competes with the LCP image or hydration. Safe to call repeatedly — the
 * caches only fetch once. */
export function RealGamesSync() {
  useEffect(() => {
    getRealGamesSnapshotLite();
    warmGamesWhenIdle();
  }, []);

  return null;
}
