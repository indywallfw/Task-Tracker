import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canSee, dmOther, getActivePeople, getChannel, getChannelMessages, getMembers, getReads, getThread, markRead, taskRefs, type ChatMessage, type ReadReceipt, type TaskRef } from "@/lib/chat";
import { Avatar } from "@/components/avatar";
import { Composer } from "@/components/chat/composer";
import { MessageBody } from "@/components/chat/message-body";
import { MessageScroller } from "@/components/chat/live";
import { OwnMessageTools } from "@/components/chat/message-tools";
import { LocalTime } from "@/components/chat/local-time";
import { ReadMark } from "@/components/chat/read-mark";
import { ChannelMembers } from "@/components/chat/members";

export async function generateMetadata({ params }: PageProps<"/chat/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const found = /^[0-9a-f-]{36}$/.test(id) ? await getChannel(id) : null;
  const c = found && (await canSee(user.id, found)) ? found : null;
  if (c?.kind === "dm") return { title: (await dmOther(c.id, user.id))?.name ?? "Chat" };
  return { title: c ? `#${c.name}` : "Chat" };
}

/** One channel or direct message: its messages, and the open thread beside them (over them on phones). */
export default async function ChannelPage({ params, searchParams }: PageProps<"/chat/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const channel = await getChannel(id);
  if (!channel || channel.archived || !(await canSee(user.id, channel))) notFound();
  const other = channel.kind === "dm" ? await dmOther(id, user.id) : null;
  const title = other ? other.name : `# ${channel.name}`;
  const where = other ? other.name : `#${channel.name}`;
  const threadId = typeof sp.thread === "string" && /^[0-9a-f-]{36}$/.test(sp.thread) ? sp.thread : null;

  const [list, thread, people, team] = await Promise.all([
    getChannelMessages(id),
    threadId ? getThread(threadId) : Promise.resolve([]),
    getMembers(id),
    other ? Promise.resolve([]) : getActivePeople(),
    markRead(user.id, id),
  ]);
  const inChannel = new Set(people.map((p) => p.id));
  const mine = [...list, ...thread].filter((m) => m.authorId === user.id);
  const [refs, readMap] = await Promise.all([taskRefs([...list, ...thread].map((m) => m.body)), getReads(mine.map((m) => m.id))]);
  const root = thread.find((m) => m.id === threadId && m.parentId === null);
  const openThread = root ? thread : [];
  // your latest message in the channel and in the open thread get "Read …" / "Sent …" in words
  const latest = new Set(
    [list.filter((m) => m.authorId === user.id).at(-1)?.id, openThread.filter((m) => m.authorId === user.id && m.id !== root?.id).at(-1)?.id].filter(
      (x): x is string => !!x,
    ),
  );
  const receipts: Receipts = { reads: readMap, dm: !!other, latest };

  return (
    <div className="flex min-h-0 flex-1">
      <div className={`${root ? "hidden lg:flex" : "flex"} min-w-0 flex-1 flex-col`}>
        <header className="flex items-center gap-2 border-b border-stone-200 px-3 py-2.5 md:px-5">
          <Link href="/chat" className="-ml-1 flex h-9 w-9 items-center justify-center rounded-md text-2xl text-stone-600 hover:bg-stone-200/50 md:hidden" aria-label="All channels">
            ‹
          </Link>
          {other && <Avatar name={other.name} size="md" />}
          <div className="min-w-0">
            <h1 className="truncate font-semibold">{title}</h1>
            {other ? (
              <p className="truncate text-xs text-stone-500">Direct message</p>
            ) : (
              channel.topic && <p className="truncate text-xs text-stone-500">{channel.topic}</p>
            )}
          </div>
          {!other && (
            <ChannelMembers
              channelId={id}
              members={people}
              others={team.filter((p) => !inChannel.has(p.id))}
              meId={user.id}
              canRemove={channel.createdById === user.id || user.role === "admin"}
            />
          )}
        </header>
        <MessageScroller lastId={list.at(-1)?.id ?? null} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 md:px-5">
          {list.length === 0 ? (
            <p className="py-10 text-center text-sm text-stone-500">
              {other ? `This is the start of your conversation with ${other.name.split(" ")[0]}. Only the two of you can see it.` : "No messages yet. Say hello, or mention a task like IWQA-31."}
            </p>
          ) : (
            <MessageList items={list} refs={refs} me={user} channelId={id} activeThread={threadId} receipts={receipts} />
          )}
        </MessageScroller>
        <div className="border-t border-stone-200 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:px-5 md:pb-3">
          <Composer channelId={id} people={people} placeholder={`Message ${where}`} />
        </div>
      </div>

      {root && (
        <aside className="flex min-w-0 flex-1 flex-col border-stone-200 lg:max-w-md lg:border-l">
          <header className="flex items-center gap-2 border-b border-stone-200 px-3 py-2.5 md:px-4">
            <Link href={`/chat/${id}`} className="-ml-1 flex h-9 w-9 items-center justify-center rounded-md text-2xl text-stone-600 hover:bg-stone-200/50 lg:hidden" aria-label="Back to channel">
              ‹
            </Link>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">Thread</h2>
              <p className="truncate text-xs text-stone-500">{where}</p>
            </div>
            <Link href={`/chat/${id}`} className="hidden rounded-md px-2 py-1 text-stone-500 hover:bg-stone-200/50 lg:block" aria-label="Close thread">
              ✕
            </Link>
          </header>
          <MessageScroller lastId={openThread.at(-1)?.id ?? null} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 md:px-4">
            <MessageItem m={root} refs={refs} me={user} channelId={id} inThread receipts={receipts} />
            <div className="my-2 flex items-center gap-2 text-xs text-stone-500">
              {openThread.length - 1} {openThread.length === 2 ? "reply" : "replies"}
              <span className="h-px flex-1 bg-stone-200" />
            </div>
            <MessageList items={openThread.filter((m) => m.id !== root.id)} after={root.createdAt} refs={refs} me={user} channelId={id} inThread receipts={receipts} />
          </MessageScroller>
          <div className="border-t border-stone-200 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:px-4 md:pb-3">
            <Composer channelId={id} parentId={root.id} people={people} placeholder="Reply…" autoFocus />
          </div>
        </aside>
      )}
    </div>
  );
}

type Me = { id: string; name: string };
type Receipts = { reads: Record<string, ReadReceipt[]>; dm: boolean; latest: Set<string> };

function MessageList({
  after,
  ...props
}: {
  items: ChatMessage[];
  refs: Record<string, TaskRef>;
  me: Me;
  channelId: string;
  activeThread?: string | null;
  inThread?: boolean;
  after?: Date;
  receipts: Receipts;
}) {
  const out: React.ReactNode[] = [];
  let prev: ChatMessage | null = null;
  let lastDay = after?.toDateString() ?? null;
  for (const m of props.items) {
    if (lastDay !== m.createdAt.toDateString()) {
      out.push(
        <div key={`d${m.id}`} className="my-3 flex items-center gap-2 text-xs font-medium text-stone-500">
          <span className="h-px flex-1 bg-stone-200" />
          <LocalTime at={m.createdAt} as="day" />
          <span className="h-px flex-1 bg-stone-200" />
        </div>,
      );
      prev = null;
      lastDay = m.createdAt.toDateString();
    }
    // the same person within five minutes reads as one block
    const compact = !!prev && prev.authorId === m.authorId && m.createdAt.getTime() - prev.createdAt.getTime() < 5 * 60000 && !prev.replies;
    out.push(<MessageItem key={m.id} m={m} compact={compact} {...props} />);
    prev = m;
  }
  return <>{out}</>;
}

function MessageItem({
  m,
  refs,
  me,
  channelId,
  compact,
  activeThread,
  inThread,
  receipts,
}: {
  m: ChatMessage;
  refs: Record<string, TaskRef>;
  me: Me;
  channelId: string;
  compact?: boolean;
  activeThread?: string | null;
  inThread?: boolean;
  receipts: Receipts;
}) {
  const own = m.authorId === me.id;
  const mark = own && (
    <ReadMark
      sentAt={m.createdAt.toISOString()}
      reads={(receipts.reads[m.id] ?? []).map((r) => ({ name: r.name, at: r.at.toISOString() }))}
      dm={receipts.dm}
      line={receipts.latest.has(m.id)}
    />
  );
  const threadHref = `/chat/${channelId}?thread=${m.id}`;
  const reply = inThread ? null : (
    <Link href={threadHref} scroll={false} className="rounded px-1.5 py-0.5 text-stone-600 hover:bg-stone-100">
      Reply in thread
    </Link>
  );
  const body = (
    <div className="text-sm leading-relaxed text-stone-800">
      <MessageBody body={m.body} refs={refs} me={me.name} />
      {m.editedAt && <span className="text-[11px] text-stone-400"> (edited)</span>}
    </div>
  );
  return (
    <div
      id={`m-${m.id}`}
      className={`group relative -mx-2 flex gap-2.5 rounded-md px-2 hover:bg-stone-50 ${compact ? "py-0.5" : "mt-2 py-1"} ${activeThread === m.id ? "bg-stone-100" : ""}`}
    >
      <div className="w-7 shrink-0 pt-0.5">
        {compact ? (
          <span className="invisible block pt-0.5 text-[10px] text-stone-400 group-hover:visible [@media(hover:none)]:visible">
            <LocalTime at={m.createdAt} as="short" />
          </span>
        ) : (
          <Avatar name={m.authorName ?? "?"} size="md" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!compact && (
          <p className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-stone-900">{m.authorName ?? "Someone"}</span>
            <span className="text-[11px] text-stone-400">
              <LocalTime at={m.createdAt} as="time" />
            </span>
          </p>
        )}
        {own ? (
          <OwnMessageTools id={m.id} body={m.body} reply={reply}>
            {body}
          </OwnMessageTools>
        ) : (
          <>
            {body}
            {reply && <div className="absolute -top-3 right-2 hidden rounded-md border border-stone-200 bg-white p-0.5 text-xs shadow-sm group-hover:flex">{reply}</div>}
          </>
        )}
        {mark && (receipts.latest.has(m.id) ? <div className="mt-0.5">{mark}</div> : <span className="absolute right-2 bottom-1">{mark}</span>)}
        {!inThread && m.replies === 0 && (
          <Link href={threadHref} scroll={false} className="text-[11px] text-stone-400 hover:underline [@media(hover:hover)]:hidden">
            Reply
          </Link>
        )}
        {!inThread && m.replies > 0 && (
          <Link href={threadHref} scroll={false} className="mt-1 inline-flex items-center gap-1.5 rounded-md py-0.5 text-xs font-medium text-brand hover:underline">
            {m.replyNames.slice(0, 3).map((n) => (
              <Avatar key={n} name={n} />
            ))}
            {m.replies} {m.replies === 1 ? "reply" : "replies"}
            {m.lastReplyAt && (
              <span className="font-normal text-stone-400">
                · last <LocalTime at={m.lastReplyAt} as="time" />
              </span>
            )}
          </Link>
        )}
      </div>
    </div>
  );
}
