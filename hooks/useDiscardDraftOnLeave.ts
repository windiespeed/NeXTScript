"use client";

import { useCallback, useEffect, useRef } from "react";
import { clearDraft } from "@/lib/draftStorage";

export const DISCARD_DRAFT_MESSAGE = "Discard this draft? What you've typed will be lost.";

// Clear timers pending per key, so React Strict Mode's mount → unmount → mount check in dev
// doesn't wipe a draft before a gated useDraftRestore() (e.g. one waiting on a fetch) reads it.
const pendingClears = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Pairs with useDraftAutosave() on "new item" forms so leaving the form inside the app discards
 * the draft instead of resurrecting it on the next visit:
 *
 * - Clicking an in-app link while the form has content asks to discard first; "Cancel" keeps
 *   the user on the form.
 * - Unmounting (any in-app navigation, including the browser Back button) clears the stored draft.
 * - A reload, tab close, or the idle auto-logout is a full page unload, which never unmounts, so
 *   the autosaved draft still survives those and is restored on the next visit.
 *
 * Returns confirmLeave(), for buttons that navigate with router.push() (e.g. "← Back"), which a
 * link-click listener can't see. It returns true when it's OK to leave.
 */
export function useDiscardDraftOnLeave(key: string | null, isDirty: boolean): () => boolean {
  const dirtyRef = useRef(isDirty);
  useEffect(() => { dirtyRef.current = isDirty; }, [isDirty]);

  useEffect(() => {
    if (!key) return;
    const pending = pendingClears.get(key);
    if (pending) { clearTimeout(pending); pendingClears.delete(key); }
    return () => {
      pendingClears.set(key, setTimeout(() => { pendingClears.delete(key); clearDraft(key); }, 0));
    };
  }, [key]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // opens a new tab/window
      const anchor = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute("download")) return;
      if (anchor.target && anchor.target !== "_self") return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // hash / same page
      if (!window.confirm(DISCARD_DRAFT_MESSAGE)) {
        e.preventDefault();
        e.stopPropagation(); // capture phase on window: keeps Next's <Link> from navigating
      }
    }
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, []);

  return useCallback(() => !dirtyRef.current || window.confirm(DISCARD_DRAFT_MESSAGE), []);
}
