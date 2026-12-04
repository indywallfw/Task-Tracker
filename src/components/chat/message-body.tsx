import Link from "next/link";
import type { TaskRef } from "@/lib/chat";

const STATUS_DOT: Record<string, string> = {
  backlog: "bg-stone-300",
  todo: "bg-sky-400",
  in_progress: "bg-amber-400",
  in_review: "bg-violet-400",
  done: "bg-emerald-500",
};

// links, task keys (OPS-12), @mentions, and *bold* / `code`
const TOKEN = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])|\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b|(@[\p{L}\p{N}._-]+)|`([^`\n]+)`|\*([^*\n]+)\*/gu;

/** A chat message as plain text with its links, task keys and mentions brought to life. */
export function MessageBody({ body, refs, me }: { body: string; refs: Record<string, TaskRef>; me: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of body.matchAll(TOKEN)) {
    if (m.index > last) parts.push(body.slice(last, m.index));
    const [whole, url, key, mention, code, bold] = m;
    if (url) {
      parts.push(
        <a key={n++} href={url} target="_blank" rel="noreferrer" className="break-all text-brand underline">
          {url}
        </a>,
      );
    } else if (key) {
      const t = refs[key];
      parts.push(
        t ? (
          <Link
            key={n++}
            href={`/tasks/${t.id}`}
            title={t.title}
            className="inline-flex max-w-full items-center gap-1 rounded bg-stone-100 px-1 align-bottom font-mono text-[0.85em] text-stone-800 hover:bg-stone-200"
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[t.status] ?? "bg-stone-300"}`} />
            <span className="shrink-0 whitespace-nowrap">{key}</span>
            <span className="truncate font-sans text-stone-500">{t.title.length > 40 ? `${t.title.slice(0, 38)}…` : t.title}</span>
          </Link>
        ) : (
          whole
        ),
      );
    } else if (mention) {
      const word = mention.slice(1).toLowerCase();
      const isMe = word === me.split(" ")[0].toLowerCase() || word === me.replace(/\s+/g, "").toLowerCase() || ["here", "channel", "everyone"].includes(word);
      parts.push(
        <span key={n++} className={`rounded px-0.5 font-medium ${isMe ? "bg-amber-100 text-amber-900" : "text-brand"}`}>
          {mention}
        </span>,
      );
    } else if (code) {
      parts.push(
        <code key={n++} className="rounded bg-stone-100 px-1 text-[0.85em]">
          {code}
        </code>,
      );
    } else if (bold) {
      parts.push(<strong key={n++}>{bold}</strong>);
    }
    last = m.index + whole.length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return <div className="whitespace-pre-wrap break-words">{parts}</div>;
}
