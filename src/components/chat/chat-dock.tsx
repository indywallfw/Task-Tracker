"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RETURN_KEY, type DockMessage, type DockRequest } from "./dock-controls";

const KEY = "chat-dock";
const MIN = 300;
const START = 400;
const PAGE = 560; // the page beside it keeps at least this much (a ticket and its fields side by side)
const DESKTOP = "(min-width: 768px)";

type Saved = { open: boolean; path: string; width: number };

function load(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Between MIN and what leaves the page PAGE wide (the menu's width is whatever it is now). */
function clamp(w: number) {
  const menu = document.querySelector("main")?.getBoundingClientRect().left ?? 0;
  return Math.round(Math.max(MIN, Math.min(w, window.innerWidth - menu - PAGE)));
}

/**
 * Chat in a column on the right of every page (desktop), opened from the chat icon in the
 * top strip. Drag its left edge to share the screen; it remembers the width, whether it was
 * open and the conversation, and stays put while you move between pages. Hidden on the full
 * chat screen, which it expands to.
 */
export function ChatDock() {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState("/panel/chat");
  const [width, setWidth] = useState(START);
  const [dragging, setDragging] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const current = useRef(src); // the conversation the column is showing now
  const state = useRef({ open, width });
  useEffect(() => {
    state.current = { open, width };
  }, [open, width]);

  const save = (patch: Partial<Saved> = {}) => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ open: state.current.open, width: state.current.width, path: current.current, ...patch }));
    } catch {}
  };

  // pick up where you left off
  useEffect(() => {
    const s = load();
    if (!s) return;
    /* eslint-disable react-hooks/set-state-in-effect -- restoring from this device's storage after hydration */
    if (s.width) setWidth(clamp(s.width));
    if (s.path?.startsWith("/panel/chat")) setSrc((current.current = s.path));
    if (s.open && window.matchMedia(DESKTOP).matches) setOpen(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // the chat icon (and the full chat screen's dock button) ask through a window event
  useEffect(() => {
    const onRequest = (e: Event) => {
      const { toggle, open: want, path } = (e as CustomEvent<DockRequest>).detail ?? {};
      const next = toggle ? !state.current.open : (want ?? state.current.open);
      if (next && path && path !== current.current) setSrc((current.current = path));
      setOpen(next);
      save({ open: next });
    };
    window.addEventListener("chat-dock", onRequest);
    return () => window.removeEventListener("chat-dock", onRequest);
  }, []);

  // messages from the column
  useEffect(() => {
    const onMessage = (e: MessageEvent<DockMessage>) => {
      if (e.origin !== location.origin || !frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data;
      if (m?.type === "chat-dock:path") {
        const changed = m.path.split("?")[0] !== current.current.split("?")[0];
        current.current = m.path;
        save();
        if (changed) router.refresh(); // opening a conversation reads it: update the icon's count
      } else if (m?.type === "chat-dock:open") {
        router.push(m.href);
      } else if (m?.type === "chat-dock:expand") {
        try {
          sessionStorage.setItem(RETURN_KEY, location.pathname + location.search);
        } catch {}
        setOpen(false);
        save({ open: false });
        router.push(m.href);
      } else if (m?.type === "chat-dock:close") {
        setOpen(false);
        save({ open: false });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);

  const shown = open && !pathname.startsWith("/chat");

  // while the column is away, point it at the conversation it last showed, so it comes back there
  useEffect(() => {
    if (!shown) setSrc(current.current); // the iframe is unmounted now: this only sets where it reopens
  }, [shown]);

  // keep the floating Docs button clear of the column
  useEffect(() => {
    document.documentElement.style.setProperty("--dock-w", shown && window.matchMedia(DESKTOP).matches ? `${width}px` : "0px");
  }, [shown, width]);

  if (!shown) return null;
  return (
    <aside
      style={{ width }}
      className="sticky top-[2.5rem] hidden h-[calc(100dvh-2.5rem)] shrink-0 self-start border-l border-stone-200 bg-[var(--background)] md:block"
      aria-label="Chat"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize chat"
        aria-valuenow={width}
        tabIndex={0}
        title="Drag to resize. Double-click to reset."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
        }}
        onPointerMove={(e) => dragging && setWidth(clamp(window.innerWidth - e.clientX))}
        onPointerUp={() => {
          setDragging(false);
          save();
        }}
        onDoubleClick={() => {
          setWidth(clamp(START));
          save({ width: clamp(START) });
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const w = clamp(width + (e.key === "ArrowLeft" ? 32 : -32));
          setWidth(w);
          save({ width: w });
        }}
        className="group absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize touch-none outline-none"
      >
        <span className={`absolute inset-y-0 left-1.5 w-0.5 transition-colors ${dragging ? "bg-brand" : "group-hover:bg-stone-300 group-focus-visible:bg-brand"}`} />
      </div>
      <iframe
        key={src}
        ref={frame}
        src={src}
        title="Chat"
        className={`h-full w-full ${dragging ? "pointer-events-none" : ""}`}
      />
    </aside>
  );
}
