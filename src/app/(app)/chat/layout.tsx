import { requireUser } from "@/lib/auth";
import { getChannels, getDirects } from "@/lib/chat";
import { ChatShell } from "@/components/chat/shell";

export const metadata = { title: "Chat" };

export default async function ChatLayout({ children }: LayoutProps<"/chat">) {
  const user = await requireUser();
  const [channels, directs] = await Promise.all([getChannels(user.id), getDirects(user.id)]);
  return (
    <ChatShell channels={channels} directs={directs}>
      {children}
    </ChatShell>
  );
}
