/** /chat: on phones the channel list (from the layout); on desktop, a prompt to pick one. */
export default function ChatHome() {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-center">
      <p className="text-sm text-stone-500">Pick a channel on the left, or start a new one.</p>
    </div>
  );
}
