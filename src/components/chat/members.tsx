"use client";

import { useEffect, useRef, useState } from "react";
import { addMembers, removeMember } from "@/actions/chat";
import { Avatar } from "@/components/avatar";

type Person = { id: string; name: string };

/**
 * The channel's people, behind a button in its header: who's in it, adding teammates,
 * removing them (the channel's creator or an admin), and leaving.
 */
export function ChannelMembers({
  base,
  channelId,
  members,
  others,
  meId,
  canRemove,
}: {
  base: string;
  channelId: string;
  members: Person[];
  others: Person[];
  meId: string;
  canRemove: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const shown = others.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          setAdding(false);
        }}
        aria-expanded={open}
        aria-label={`${members.length} ${members.length === 1 ? "member" : "members"}`}
        className="flex items-center gap-1.5 rounded-md border border-stone-200 px-2 py-1 text-xs text-stone-600 hover:bg-stone-100"
      >
        <span className="flex -space-x-1.5">
          {members.slice(0, 3).map((m) => (
            <span key={m.id} className="rounded-full ring-2 ring-white">
              <Avatar name={m.name} />
            </span>
          ))}
        </span>
        {members.length}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-72 max-w-[calc(100vw-1.5rem)] rounded-lg border border-stone-200 bg-white p-2 shadow-lg">
          {adding ? (
            <form
              action={async (fd) => {
                await addMembers(fd);
                setAdding(false);
                setQ("");
              }}
            >
              <input type="hidden" name="channelId" value={channelId} />
              <p className="px-1 pb-1.5 text-sm font-medium">Add people</p>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names" className="input mb-1.5 w-full text-sm" autoFocus />
              <div className="max-h-60 overflow-y-auto">
                {shown.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-stone-50">
                    <input type="checkbox" name="member" value={p.id} />
                    <Avatar name={p.name} />
                    <span className="truncate">{p.name}</span>
                  </label>
                ))}
                {shown.length === 0 && <p className="px-1.5 py-2 text-xs text-stone-500">{others.length ? "No one matches." : "Everyone's already here."}</p>}
              </div>
              <div className="mt-2 flex gap-2">
                <button className="btn py-1 text-xs" disabled={!others.length}>
                  Add
                </button>
                <button type="button" onClick={() => setAdding(false)} className="btn-secondary py-1 text-xs">
                  Back
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex items-center justify-between px-1 pb-1.5">
                <p className="text-sm font-medium">
                  {members.length} {members.length === 1 ? "member" : "members"}
                </p>
                <button type="button" onClick={() => setAdding(true)} className="rounded-md px-2 py-1 text-xs font-medium text-brand hover:bg-stone-100">
                  + Add people
                </button>
              </div>
              <ul className="max-h-64 overflow-y-auto">
                {members.map((m) => (
                  <li key={m.id} className="group/m flex items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-stone-50">
                    <Avatar name={m.name} />
                    <span className="min-w-0 flex-1 truncate">
                      {m.name}
                      {m.id === meId && <span className="text-stone-400"> (you)</span>}
                    </span>
                    {canRemove && m.id !== meId && (
                      <form
                        action={removeMember}
                        onSubmit={(e) => {
                          if (!window.confirm(`Remove ${m.name} from this channel?`)) e.preventDefault();
                        }}
                      >
                        <input type="hidden" name="channelId" value={channelId} />
                        <input type="hidden" name="userId" value={m.id} />
                        <button className="rounded px-1.5 text-xs text-stone-500 hover:bg-red-50 hover:text-red-700">Remove</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
              <form
                action={removeMember}
                onSubmit={(e) => {
                  if (!window.confirm("Leave this channel? You won't see it until someone adds you back.")) e.preventDefault();
                }}
                className="mt-1 border-t border-stone-200 pt-1"
              >
                <input type="hidden" name="channelId" value={channelId} />
                <input type="hidden" name="userId" value={meId} />
                <input type="hidden" name="back" value={base} />
                <button className="w-full rounded-md px-1.5 py-1.5 text-left text-sm text-red-700 hover:bg-red-50">Leave channel</button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
