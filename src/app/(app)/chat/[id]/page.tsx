import { requireUser } from "@/lib/auth";
import { canSee, dmOther, getChannel } from "@/lib/chat";
import { ChannelView } from "@/components/chat/channel-view";

export async function generateMetadata({ params }: PageProps<"/chat/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const found = /^[0-9a-f-]{36}$/.test(id) ? await getChannel(id) : null;
  const c = found && (await canSee(user.id, found)) ? found : null;
  if (c?.kind === "dm") return { title: (await dmOther(c.id, user.id))?.name ?? "Chat" };
  return { title: c ? `#${c.name}` : "Chat" };
}

/** One channel or direct message, full width. The same view docks beside any page at /panel/chat/<id>. */
export default async function ChannelPage({ params, searchParams }: PageProps<"/chat/[id]">) {
  const { id } = await params;
  return <ChannelView id={id} thread={(await searchParams).thread} base="/chat" />;
}
