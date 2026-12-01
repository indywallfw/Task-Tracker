/** "Waiting on Ravi · 2d" — a task blocked on a teammate. */
export function waitingAge(since: Date | string | null) {
  if (!since) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(since).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

export function WaitingChip({ name, reason, since }: { name: string | null; reason?: string; since?: Date | string | null }) {
  if (!name) return null;
  const age = waitingAge(since ?? null);
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-amber-50 px-1.5 text-[11px] text-amber-800 ring-1 ring-amber-200"
      title={`Waiting on ${name}${reason ? `: ${reason}` : ""}${age ? ` (${age})` : ""}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6 2h12M6 22h12M7 2v4a5 5 0 0 0 10 0V2M7 22v-4a5 5 0 0 1 10 0v4" />
      </svg>
      {name.split(" ")[0]}
      {age && <span className="text-amber-600">· {age}</span>}
    </span>
  );
}
