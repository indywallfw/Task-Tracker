"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { requestDock } from "./dock-controls";

type Chat = { unread: number; mentions: number; channelId: string | null };

/**
 * The chat icon in the top strip, with its unread count. On desktop it opens or closes chat
 * in a column beside the page (at the newest unread conversation); on phones it goes to chat.
 */
export function ChatButton({ chat }: { chat: Chat }) {
  const pathname = usePathname();
  const href = chat.unread && chat.channelId ? `/chat/${chat.channelId}` : "/chat";
  const label = chat.unread ? `Chat: ${chat.unread} unread${chat.mentions ? `, ${chat.mentions} for you` : ""}` : "Chat";
  return (
    <Link
      href={href}
      onClick={(e) => {
        if (pathname.startsWith("/chat") || !window.matchMedia("(min-width: 768px)").matches) return;
        e.preventDefault();
        requestDock({ toggle: true, path: chat.unread && chat.channelId ? `/panel/chat/${chat.channelId}` : undefined });
      }}
      aria-label={label}
      title={label}
      className="flex shrink-0 items-center gap-1 text-xs font-medium"
    >
      <span
        className={`flex items-center gap-1 rounded-full px-2 py-0.5 ${
          chat.unread ? "border border-red-300 text-red-600 hover:bg-red-50" : "text-stone-500 hover:bg-stone-200/50 hover:text-stone-800"
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 20l1.3-3.9A8 8 0 1 1 8.3 19.4L4 20z" />
        </svg>
        {chat.unread > 0 && (chat.unread > 99 ? "99+" : chat.unread)}
      </span>
      {chat.mentions > 0 && <span className="flex items-center rounded-full border border-amber-300 px-1.5 py-0.5 text-amber-700">@{chat.mentions}</span>}
    </Link>
  );
}
