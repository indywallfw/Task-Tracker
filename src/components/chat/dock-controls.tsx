"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Chat docked beside any page: the column is an iframe of /panel/chat/…, and these pieces
 * pass messages between it and the page around it (same origin only).
 */
export type DockMessage =
  | { type: "chat-dock:path"; path: string }
  | { type: "chat-dock:open"; href: string }
  | { type: "chat-dock:expand"; href: string }
  | { type: "chat-dock:close" };

/** Asks the docked column (from anywhere on the page) to open, optionally at a conversation. */
export type DockRequest = { open?: boolean; toggle?: boolean; path?: string };
export function requestDock(detail: DockRequest) {
  window.dispatchEvent(new CustomEvent<DockRequest>("chat-dock", { detail }));
}

/** Where to go back to when the full chat screen is docked again. */
export const RETURN_KEY = "chat-dock-return";

function toParent(msg: DockMessage) {
  if (window.parent !== window) window.parent.postMessage(msg, location.origin);
}

/** Expand to the full chat screen, and close the column. Shown in the docked column's headers. */
export function PanelControls({ expandTo }: { expandTo: string }) {
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        onClick={() => toParent({ type: "chat-dock:expand", href: expandTo })}
        className="flex h-8 w-8 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200/50 hover:text-stone-800"
        aria-label="Expand to full screen"
        title="Expand to full screen"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" />
        </svg>
      </button>
      <button
        type="button"
        onClick={() => toParent({ type: "chat-dock:close" })}
        className="flex h-8 w-8 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200/50 hover:text-stone-800"
        aria-label="Close chat"
        title="Close chat"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </span>
  );
}

/** On the full chat screen (desktop): dock it back beside the page you came from. */
export function DockButton({ path }: { path: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        let back = "/";
        try {
          back = sessionStorage.getItem(RETURN_KEY) || "/";
        } catch {}
        requestDock({ open: true, path });
        router.push(back);
      }}
      className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200/50 hover:text-stone-800 md:flex"
      aria-label="Dock beside the page"
      title="Dock beside the page"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M14 10h6M14 10V4M14 10l6-6M10 14H4M10 14v6M10 14l-6 6" />
      </svg>
    </button>
  );
}

/**
 * Inside the docked column: tells the page which conversation is open, and sends links that
 * lead out of chat (a task, a doc, a new channel) to the page instead of opening them in the column.
 */
export function PanelBridge() {
  const path = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    toParent({ type: "chat-dock:path", path: path + (search ? `?${search}` : "") });
  }, [path, search]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || !a.href) return;
      const url = new URL(a.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/panel/")) return;
      e.preventDefault();
      e.stopPropagation();
      toParent({ type: "chat-dock:open", href: url.pathname + url.search + url.hash });
    };
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("click", onClick, true);
    };
  }, []);
  return null;
}
