import { NewChannelForm } from "@/components/chat/new-channel";
import { requireUser } from "@/lib/auth";
import { getActivePeople } from "@/lib/chat";

export const metadata = { title: "New channel" };

export default async function NewChannelPage() {
  const user = await requireUser();
  const people = (await getActivePeople()).filter((p) => p.id !== user.id);
  return (
    <div className="flex flex-1 items-start justify-center overflow-y-auto p-4 md:items-center md:p-6">
      <NewChannelForm people={people} />
    </div>
  );
}
