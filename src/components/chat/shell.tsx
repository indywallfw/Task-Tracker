"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ChannelRow, DirectRow } from "@/lib/chat";
import { Avatar } from "@/components/avatar";
import { ChatPoller } from "./live";
import { DockButton, PanelControls } from "./dock-controls";

/**
 * Chat's two panes: channels and direct messages on the left, the open conversation on the
 * right. When narrow it's one at a time: the list, or a conversation filling the space. That's
 * phones, and the column docked beside a page (base "/panel/chat", which fills its iframe).
 */
export function ChatShell({
  channels,
  directs,
  base = "/chat",
  panel,
  children,
}: {
  channels: ChannelRow[];
  directs: DirectRow[];
  base?: string;
  panel?: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const inChannel = path !== base;
  return (
    <div className={`flex ${panel ? "h-dvh" : "h-[calc(100dvh-45px-2.5rem-env(safe-area-inset-top))] md:h-[calc(100dvh-2.5rem)]"}`}>
      <ChatPoller />
      <aside className={`${inChannel ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-stone-200 md:w-60 md:border-r`}>
        <div className={`flex items-center gap-1 ${panel ? "px-3 pt-2.5" : "px-4 pt-4"} pb-2`}>
          <h1 className="flex-1 text-lg font-semibold tracking-tight">Chat</h1>
          <Link href="/chat/new" className="rounded-md px-2 py-1 text-sm text-stone-600 hover:bg-stone-200/50" aria-label="New channel">
            + Channel
          </Link>
          {panel ? <PanelControls expandTo="/chat" /> : <DockButton path="/panel/chat" />}
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          <p className="px-2 pt-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-stone-500">Channels</p>
          {channels.map((c) => {
            const active = path === `${base}/${c.id}`;
            return (
              <Link
                key={c.id}
                href={`${base}/${c.id}`}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 rounded-md px-2 py-2.5 text-sm md:py-1.5 ${
                  active ? "bg-brand font-medium text-on-brand" : c.unread ? "font-semibold text-stone-900 hover:bg-stone-200/50" : "text-stone-600 hover:bg-stone-200/50"
                }`}
              >
                <span className="opacity-60">#</span>
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                {c.unread > 0 && !active && <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-medium leading-5 text-white">{c.unread}</span>}
              </Link>
            );
          })}
          <p className="px-2 pt-4 pb-1 text-[11px] font-medium uppercase tracking-wide text-stone-500">Direct messages</p>
          {directs.map((d) => {
            const active = !!d.channelId && path === `${base}/${d.channelId}`;
            return (
              <Link
                key={d.userId}
                href={d.channelId ? `${base}/${d.channelId}` : `${base}/dm/${d.userId}`}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 rounded-md px-2 py-2 text-sm md:py-1.5 ${
                  active ? "bg-brand font-medium text-on-brand" : d.unread ? "font-semibold text-stone-900 hover:bg-stone-200/50" : "text-stone-600 hover:bg-stone-200/50"
                }`}
              >
                <Avatar name={d.name} />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                {d.unread > 0 && !active && <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-medium leading-5 text-white">{d.unread}</span>}
              </Link>
            );
          })}
          {directs.length === 0 && <p className="px-2 py-1 text-xs text-stone-500">No teammates yet.</p>}
        </nav>
      </aside>
      <section className={`${inChannel ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>{children}</section>
    </div>
  );
}
