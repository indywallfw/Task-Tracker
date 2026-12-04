import { NewChannelForm } from "@/components/chat/new-channel";

export const metadata = { title: "New channel" };

export default function NewChannelPage() {
  return (
    <div className="flex flex-1 items-start justify-center p-4 md:items-center md:p-6">
      <NewChannelForm />
    </div>
  );
}
