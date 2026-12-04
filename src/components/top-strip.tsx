import Link from "next/link";
import type { PulseItem } from "@/lib/my-work";

type Pulse = { items: PulseItem[]; inProgress: number; blocked: number };
type Chat = { unread: number; mentions: number; channelId: string | null };

/**
 * The strip across the top of every page: one ring per product's active launch pipeline,
 * the team's state (desktop only), and chat with its unread count at the right.
 * Pinned under the phone header; at the very top on desktop. Fixed 2.5rem tall: the chat screen and the editor toolbar allow for it.
 */
export function TopStrip({ pulse, chat }: { pulse: Pulse; chat: Chat }) {
  return (
    <div className="sticky top-[calc(env(safe-area-inset-top)+45px)] z-20 h-[2.5rem] border-b border-stone-200 bg-[var(--background)] md:top-0">
      <div className="flex h-full items-center gap-4 px-4 md:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-4 overflow-x-auto [scrollbar-width:none]">
          {pulse.items.map((p) => (
            <Link
              key={p.productId}
              href={`/products/${p.productId}?tab=pipeline`}
              className="flex shrink-0 items-center gap-1.5 rounded-md text-xs text-stone-700 hover:text-stone-950"
              title={`${p.product} ${p.version}: ${p.percent}% ready${p.blocked ? `, ${p.blocked} blocked` : ""}${p.overdue ? `, ${p.overdue} overdue` : ""}`}
            >
              <Ring percent={p.percent} warn={p.blocked > 0 || p.overdue > 0} />
              <span className="max-w-[7rem] truncate font-medium">{p.product}</span>
              <span className="text-stone-500">{p.percent}%</span>
            </Link>
          ))}
          {pulse.items.length === 0 && <span className="shrink-0 text-xs text-stone-500">No launch pipelines running.</span>}
        </div>
        <span className="hidden shrink-0 text-xs text-stone-500 md:inline">
          {pulse.inProgress} in progress
          {pulse.blocked > 0 && <span className="text-red-600"> · {pulse.blocked} blocked</span>}
        </span>
        <span className="hidden h-4 w-px bg-stone-200 md:block" aria-hidden />
        <ChatButton chat={chat} />
      </div>
    </div>
  );
}

function ChatButton({ chat }: { chat: Chat }) {
  const href = chat.unread && chat.channelId ? `/chat/${chat.channelId}` : "/chat";
  const label = chat.unread
    ? `Chat: ${chat.unread} unread${chat.mentions ? `, ${chat.mentions} mentioning you` : ""}`
    : "Chat";
  return (
    <Link href={href} aria-label={label} title={label} className="flex shrink-0 items-center gap-1 text-xs font-medium">
      <span
        className={`flex items-center gap-1 rounded-full px-2 py-0.5 ${
          chat.unread ? "border border-red-300 text-red-600 hover:bg-red-50" : "text-stone-500 hover:bg-stone-200/50 hover:text-stone-800"
        }`}
      >
        <BubbleIcon />
        {chat.unread > 0 && (chat.unread > 99 ? "99+" : chat.unread)}
      </span>
      {chat.mentions > 0 && (
        <span className="flex items-center rounded-full border border-amber-300 px-1.5 py-0.5 text-amber-700">@{chat.mentions}</span>
      )}
    </Link>
  );
}

function BubbleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 20l1.3-3.9A8 8 0 1 1 8.3 19.4L4 20z" />
    </svg>
  );
}

function Ring({ percent, warn }: { percent: number; warn: boolean }) {
  const r = 8;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5 -rotate-90" aria-hidden>
      <circle cx="10" cy="10" r={r} fill="none" strokeWidth="3" className="stroke-stone-200" />
      <circle
        cx="10"
        cy="10"
        r={r}
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${(percent / 100) * c} ${c}`}
        className={warn ? "stroke-amber-500" : "stroke-emerald-500"}
      />
    </svg>
  );
}
