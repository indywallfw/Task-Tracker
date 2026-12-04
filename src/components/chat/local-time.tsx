"use client";

/** A time or day shown in the viewer's own timezone (the server may be in another). */
export function LocalTime({ at, as }: { at: Date | string; as: "time" | "short" | "day" }) {
  const d = new Date(at);
  let text: string;
  if (as === "day") {
    const today = new Date();
    const y = new Date(today);
    y.setDate(today.getDate() - 1);
    text =
      d.toDateString() === today.toDateString()
        ? "Today"
        : d.toDateString() === y.toDateString()
          ? "Yesterday"
          : d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  } else {
    text = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    if (as === "short") text = text.replace(/\s?[AP]M$/i, "");
  }
  return (
    <time dateTime={d.toISOString()} title={fullTime(d)} suppressHydrationWarning>
      {text}
    </time>
  );
}

/** "Fri 4 Dec, 10:52 pm" in the viewer's timezone, for tooltips. */
export function fullTime(d: Date) {
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** "10:52 pm" today, "Thu 10:52 pm" this week, "3 Dec, 10:52 pm" before that. */
export function shortWhen(d: Date) {
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return time;
  if (now.getTime() - d.getTime() < 6 * 86400000) return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${time}`;
}
