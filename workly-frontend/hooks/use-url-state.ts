"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";

/** Reads and changes query parameters without a page load. An empty value removes the parameter. */
export function useUrlState() {
  const params = useSearchParams();
  const update = useCallback((changes: Record<string, string | null>, addToHistory = false) => {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    // Lists of ids stay readable: "1,2" and not "1%2C2".
    const query = url.searchParams.toString().replaceAll("%2C", ",");
    const next = url.pathname + (query && "?" + query);
    if (addToHistory) window.history.pushState(null, "", next);
    else window.history.replaceState(null, "", next);
  }, []);
  return [params, update] as const;
}
