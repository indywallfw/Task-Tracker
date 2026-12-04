"use client";

import { useActionState } from "react";
import { createChannel } from "@/actions/chat";

export function NewChannelForm() {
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
      {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button className="btn" disabled={pending}>
        Create
      </button>
    </form>
  );
}
