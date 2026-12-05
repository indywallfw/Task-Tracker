"use client";

import { useActionState } from "react";
import { createChannel } from "@/actions/chat";
import { Avatar } from "@/components/avatar";

export function NewChannelForm({ people }: { people: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createChannel, undefined);
  return (
    <form action={action} className="card w-full max-w-sm space-y-3 p-4">
      <p className="font-medium">New channel</p>
      <label className="block text-sm">
        <span className="label">Name</span>
        <input name="name" required maxLength={40} placeholder="e.g. indywall-launch" className="input mt-1 w-full" autoFocus />
      </label>
      <label className="block text-sm">
        <span className="label">What it&apos;s for (optional)</span>
        <input name="topic" maxLength={200} className="input mt-1 w-full" />
      </label>
      <fieldset className="text-sm">
        <legend className="label">Who&apos;s in it</legend>
        <p className="mt-0.5 text-xs text-stone-500">Only members can see the channel. You can add more people later.</p>
        <div className="mt-1.5 max-h-56 overflow-y-auto rounded-md border border-stone-200 p-1">
          {people.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1.5 hover:bg-stone-50">
              <input type="checkbox" name="member" value={p.id} />
              <Avatar name={p.name} />
              <span className="truncate">{p.name}</span>
            </label>
          ))}
          {people.length === 0 && <p className="px-1.5 py-1.5 text-xs text-stone-500">No teammates yet.</p>}
        </div>
      </fieldset>
      {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button className="btn" disabled={pending}>
        Create
      </button>
    </form>
  );
}
