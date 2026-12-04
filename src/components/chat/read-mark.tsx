"use client";

import { fullTime, shortWhen } from "./local-time";

type Read = { name: string; at: string };

/**
 * Read receipt on your own message: ✓ sent, ✓✓ read (blue). The tooltip has the sent time and
 * who read it when. `line` adds the words under your latest message: "Read 10:52 pm" in a
 * direct message, "Read by Ravi, Sam" in a channel, or "Sent 10:50 pm".
 */
export function ReadMark({ sentAt, reads, dm, line }: { sentAt: string; reads: Read[]; dm: boolean; line?: boolean }) {
  const sent = new Date(sentAt);
  const read = reads.length > 0;
  const who = reads.map((r) => `${dm ? "" : `${r.name} `}${fullTime(new Date(r.at))}`).join("\n");
  const tip = `Sent ${fullTime(sent)}${read ? `\nRead${dm ? " " : " by\n"}${who}` : "\nNot read yet"}`;
  let words = `Sent ${shortWhen(sent)}`;
  if (read) {
    const names = reads.map((r) => r.name.split(" ")[0]);
    words = dm ? `Read ${shortWhen(new Date(reads[0].at))}` : `Read by ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}`;
  }
  return (
    <span title={tip} className={`inline-flex items-center gap-1 text-[11px] ${read ? "text-sky-600" : "text-stone-400"}`} suppressHydrationWarning>
      <span aria-label={read ? "Read" : "Sent"} className="tracking-[-0.2em]">
        {read ? "✓✓" : "✓"}
      </span>
      {line && (
        <span className={`ml-1 ${read ? "text-sky-700" : "text-stone-500"}`} suppressHydrationWarning>
          {words}
        </span>
      )}
    </span>
  );
}
