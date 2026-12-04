import { requireUser } from "@/lib/auth";
import { getChannels } from "@/lib/chat";
import { ChatShell } from "@/components/chat/shell";

export const metadata = { title: "Chat" };

export default async function ChatLayout({ children }: LayoutProps<"/chat">) {
  const user = await requireUser();
  const channels = await getChannels(user.id);
  return <ChatShell channels={channels}>{children}</ChatShell>;
}
