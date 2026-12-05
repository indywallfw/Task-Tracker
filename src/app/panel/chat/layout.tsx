import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { getChannels, getDirects } from "@/lib/chat";
import { ChatShell } from "@/components/chat/shell";
import { PanelBridge } from "@/components/chat/dock-controls";

export const metadata = { title: "Chat" };

/** Chat for the column docked beside every page (loaded in an iframe by ChatDock). */
export default async function PanelChatLayout({ children }: LayoutProps<"/panel/chat">) {
  const user = await requireUser();
  const [channels, directs] = await Promise.all([getChannels(user.id), getDirects(user.id)]);
  return (
    <ChatShell channels={channels} directs={directs} base="/panel/chat" panel>
      <Suspense>
        <PanelBridge />
      </Suspense>
      {children}
    </ChatShell>
  );
}
