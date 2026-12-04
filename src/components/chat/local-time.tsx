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
    <time dateTime={d.toISOString()} suppressHydrationWarning>
      {text}
    </time>
  );
}
