"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Re-checks for new messages every few seconds while the page is on screen. */
export function ChatPoller({ seconds = 4 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && router.refresh();
    const t = setInterval(tick, seconds * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, seconds]);
  return null;
}

/**
 * A message list that starts at the bottom and follows new messages, unless you've scrolled up
 * to read. (Each re-check marks the channel read on the server.)
 */
export function MessageScroller({ lastId, children, className }: { lastId: string | null; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const seen = useRef<string | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // a link to one message (#m-…) scrolls to it the first time
    if (seen.current === null && location.hash.startsWith("#m-")) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "center" });
    } else if (pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
    seen.current = lastId;
  }, [lastId]);

  return (
    <div
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className={className}
    >
      {children}
    </div>
  );
}
