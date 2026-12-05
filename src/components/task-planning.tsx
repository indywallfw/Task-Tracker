"use client";

import { useState } from "react";
import { STATUSES } from "@/lib/constants";

/**
 * Status select for the task page. Most choices save at once; Stale asks why first.
 * Posts to the given action with id, status and staleReason.
 */
export function StatusPicker({
  action,
  id,
  status,
  staleReason,
}: {
  action: (formData: FormData) => Promise<void>;
  id: string;
  status: string;
  staleReason: string;
}) {
  const [value, setValue] = useState(status);
  const askReason = value === "stale" && status !== "stale";
  return (
    <form action={action} className="space-y-1.5">
      <input type="hidden" name="id" value={id} />
      <select
        className="input py-1.5"
        name="status"
        value={value}
        aria-label="Status"
        onChange={(e) => {
          setValue(e.target.value);
          if (e.target.value !== "stale") e.currentTarget.form?.requestSubmit();
        }}
      >
        {STATUSES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      {askReason && (
        <div className="space-y-1.5 rounded border border-stone-200 p-2">
          <label className="block text-xs text-stone-600" htmlFor="staleReason">
            Why is it no longer relevant?
          </label>
          <input
            className="input py-1 text-sm"
            id="staleReason"
            name="staleReason"
            required
            autoFocus
            maxLength={300}
            placeholder="e.g. client dropped this feature"
          />
          <div className="flex gap-1.5">
            <button className="btn py-1 text-sm">Mark stale</button>
            <button type="button" className="btn-secondary py-1 text-sm" onClick={() => setValue(status)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {status === "stale" && staleReason && <p className="text-xs text-stone-500">Stale: {staleReason}</p>}
    </form>
  );
}

/**
 * Due date for the task page. A first due date saves at once; moving an existing one
 * asks why (kept in the task's history), like a project change log.
 */
export function DueDatePicker({
  action,
  id,
  due,
  closed,
}: {
  action: (formData: FormData) => Promise<void>;
  id: string;
  due: string | null;
  closed: boolean;
}) {
  const [value, setValue] = useState(due ?? "");
  const moving = !!due && !!value && value !== due && !closed;
  return (
    <form action={action} className="space-y-1.5">
      <input type="hidden" name="id" value={id} />
      <input
        className="input py-1.5"
        type="date"
        name="dueDate"
        value={value}
        aria-label="Due date"
        onChange={(e) => {
          setValue(e.target.value);
          const next = e.target.value;
          // only a move of an existing date needs a reason
          if (!(due && next && next !== due && !closed)) e.currentTarget.form?.requestSubmit();
        }}
      />
      {moving && (
        <div className="space-y-1.5 rounded border border-stone-200 p-2">
          <label className="block text-xs text-stone-600" htmlFor="dueDateReason">
            Why is the due date moving?
          </label>
          <input
            className="input py-1 text-sm"
            id="dueDateReason"
            name="dueDateReason"
            required
            autoFocus
            maxLength={300}
            placeholder="e.g. waiting on client feedback"
          />
          <div className="flex gap-1.5">
            <button className="btn py-1 text-sm">Move date</button>
            <button type="button" className="btn-secondary py-1 text-sm" onClick={() => setValue(due ?? "")}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
