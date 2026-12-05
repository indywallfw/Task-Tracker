import { ChannelView } from "@/components/chat/channel-view";

/** A conversation in the docked column. */
export default async function PanelChannelPage({ params, searchParams }: PageProps<"/panel/chat/[id]">) {
  const { id } = await params;
  return <ChannelView id={id} thread={(await searchParams).thread} base="/panel/chat" panel />;
}
