"use client";

import { useState } from "react";
import { deleteMessage, editMessage } from "@/actions/chat";

/** Edit and delete for your own message; editing swaps the text for a box. */
export function OwnMessageTools({ id, body, reply, children }: { id: string; body: string; reply?: React.ReactNode; children: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <form
        action={async (fd) => {
          await editMessage(fd);
          setEditing(false);
        }}
        className="mt-1 space-y-1.5"
      >
        <input type="hidden" name="id" value={id} />
        <textarea
          name="body"
          defaultValue={body}
          rows={Math.min(8, body.split("\n").length + 1)}
          className="input w-full text-sm"
          autoFocus
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        />
        <div className="flex gap-2">
          <button className="btn py-1 text-xs">Save</button>
          <button type="button" onClick={() => setEditing(false)} className="btn-secondary py-1 text-xs">
            Cancel
          </button>
        </div>
      </form>
    );
  }
  return (
    <>
      {children}
      <div className="absolute -top-3 right-2 hidden gap-0.5 rounded-md border border-stone-200 bg-white p-0.5 text-xs shadow-sm group-hover:flex">
        {reply}
        <button type="button" onClick={() => setEditing(true)} className="rounded px-1.5 py-0.5 text-stone-600 hover:bg-stone-100">
          Edit
        </button>
        <form
          action={deleteMessage}
          onSubmit={(e) => {
            if (!window.confirm("Delete this message? Replies in its thread go too.")) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={id} />
          <button className="rounded px-1.5 py-0.5 text-red-600 hover:bg-red-50">Delete</button>
        </form>
      </div>
    </>
  );
}
