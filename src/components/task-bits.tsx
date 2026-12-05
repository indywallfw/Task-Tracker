import { formatDate, isClosed, priorityMeta, statusDot, statusLabel, todayISO } from "@/lib/constants";

export function StatusPill({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-stone-600">
      <span className={`h-2 w-2 rounded-full ${statusDot(status)}`} />
      {statusLabel(status)}
    </span>
  );
}

export function PriorityText({ priority }: { priority: string }) {
  if (priority === "none") return null;
  const p = priorityMeta(priority);
  return <span className={`text-xs ${p.className}`}>{p.label}</span>;
}

export function DueDate({ date, done }: { date: string | null; done?: boolean }) {
  if (!date) return null;
  const overdue = !done && date < todayISO();
  return (
    <span className={`text-xs ${overdue ? "font-medium text-red-700" : "text-stone-500"}`}>
      {overdue ? "Overdue · " : ""}
      {formatDate(date)}
    </span>
  );
}

/** Blocked: waiting on unfinished tasks, on a teammate, or on something outside the team. Closed tasks never are. */
export function isBlocked(t: { status: string; blockingCount: number; waitingOnId: string | null; blockedReason: string }) {
  return !isClosed(t.status) && (t.blockingCount > 0 || !!t.waitingOnId || !!t.blockedReason);
}

/** "Blocked by 2 tasks" / "Blocked: client sign-off". Waiting on a person has its own chip. */
export function BlockedChip({ status, count, reason }: { status: string; count: number; reason: string }) {
  if (isClosed(status) || (!count && !reason)) return null;
  const text = count ? `Blocked by ${count} task${count === 1 ? "" : "s"}` : "Blocked";
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-red-50 px-1.5 text-[11px] text-red-800 ring-1 ring-red-200"
      title={[count && `Waiting on ${count} unfinished task${count === 1 ? "" : "s"}`, reason && `Blocked: ${reason}`].filter(Boolean).join(" · ")}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="9" />
        <path d="M5.6 5.6l12.8 12.8" />
      </svg>
      {text}
    </span>
  );
}

/** "2/5" sub-tasks done. */
export function SubtaskCount({ total, open }: { total: number; open: number }) {
  if (!total) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-stone-500" title={`${total - open} of ${total} sub-tasks finished`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 6h10M4 12h10M4 18h6M17 15l2 2 4-4" />
      </svg>
      {total - open}/{total}
    </span>
  );
}

/** "6 h" estimate. */
export function Hours({ value, title = "Estimated hours" }: { value: number | null; title?: string }) {
  if (value === null || value === undefined) return null;
  return (
    <span className="text-[11px] text-stone-500" title={title}>
      {formatHours(value)}
    </span>
  );
}

export const formatHours = (h: number) => `${Number(h.toFixed(2))} h`;
