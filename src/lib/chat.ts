import "server-only";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { channelReads, channels, db, messages, projects, tasks, users } from "@/db";

/**
 * Team chat: open channels with threads. Everyone sees every channel (a small team);
 * new messages arrive by the page re-checking every few seconds.
 */

export type ChannelRow = { id: string; name: string; topic: string; unread: number; lastAt: Date | null };

/** Channels with how many messages (by others) arrived since this person last read each. */
export async function getChannels(userId: string): Promise<ChannelRow[]> {
  const rows = await db
    .select({
      id: channels.id,
      name: channels.name,
      topic: channels.topic,
      lastAt: sql<Date | null>`(select max(${messages.createdAt}) from ${messages} where ${messages.channelId} = ${channels.id})`.mapWith(
        (v) => (v ? new Date(v) : null),
      ),
      unread: sql<number>`(select count(*)::int from ${messages} where ${messages.channelId} = ${channels.id}
        and ${messages.authorId} is distinct from ${userId}
        and ${messages.createdAt} > coalesce(${channelReads.readAt}, 'epoch'))`,
    })
    .from(channels)
    .leftJoin(channelReads, and(eq(channelReads.channelId, channels.id), eq(channelReads.userId, userId)))
    .where(eq(channels.archived, false))
    .orderBy(asc(channels.name));
  return rows;
}

/** Total unread across channels, for the sidebar. */
export async function unreadTotal(userId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .innerJoin(channels, and(eq(channels.id, messages.channelId), eq(channels.archived, false)))
    .leftJoin(channelReads, and(eq(channelReads.channelId, messages.channelId), eq(channelReads.userId, userId)))
    .where(and(sql`${messages.authorId} is distinct from ${userId}`, sql`${messages.createdAt} > coalesce(${channelReads.readAt}, 'epoch')`));
  return r?.n ?? 0;
}

export async function markRead(userId: string, channelId: string) {
  await db
    .insert(channelReads)
    .values({ userId, channelId, readAt: new Date() })
    .onConflictDoUpdate({ target: [channelReads.userId, channelReads.channelId], set: { readAt: new Date() } });
}

export type ChatMessage = {
  id: string;
  parentId: string | null;
  authorId: string | null;
  authorName: string | null;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  replies: number;
  lastReplyAt: Date | null;
  replyNames: string[];
};

const author = alias(users, "author");

function messageColumns() {
  const r = alias(messages, "r");
  return {
    id: messages.id,
    parentId: messages.parentId,
    authorId: messages.authorId,
    authorName: author.name,
    body: messages.body,
    createdAt: messages.createdAt,
    editedAt: messages.editedAt,
    replies: sql<number>`(select count(*)::int from ${messages} ${r} where ${r.parentId} = ${messages.id})`,
    lastReplyAt: sql<Date | null>`(select max(${r.createdAt}) from ${messages} ${r} where ${r.parentId} = ${messages.id})`.mapWith((v) =>
      v ? new Date(v) : null,
    ),
    replyNames: sql<string[]>`coalesce((select array_agg(distinct u.name) from ${messages} ${r} join ${users} u on u.id = ${r.authorId} where ${r.parentId} = ${messages.id}), '{}')`,
  };
}

/** The channel's latest top-level messages, oldest first. */
export async function getChannelMessages(channelId: string, limit = 150): Promise<ChatMessage[]> {
  const rows = await db
    .select(messageColumns())
    .from(messages)
    .leftJoin(author, eq(author.id, messages.authorId))
    .where(and(eq(messages.channelId, channelId), isNull(messages.parentId)))
    .orderBy(desc(messages.createdAt))
    .limit(limit);
  return rows.reverse();
}

/** A thread: the message and its replies, oldest first. */
export async function getThread(rootId: string): Promise<ChatMessage[]> {
  return db
    .select(messageColumns())
    .from(messages)
    .leftJoin(author, eq(author.id, messages.authorId))
    .where(or(eq(messages.id, rootId), eq(messages.parentId, rootId)))
    .orderBy(asc(messages.createdAt));
}

export async function getChannel(id: string) {
  const [c] = await db.select().from(channels).where(eq(channels.id, id));
  return c ?? null;
}

export function channelSlug(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

const TASK_KEY = /\b([A-Z][A-Z0-9]{1,9})-(\d{1,6})\b/g;

export type TaskRef = { id: string; title: string; status: string };

/** Looks up the task keys (OPS-12) mentioned in these messages. */
export async function taskRefs(bodies: string[]): Promise<Record<string, TaskRef>> {
  const pairs = new Map<string, { key: string; number: number }>();
  for (const b of bodies) for (const m of b.matchAll(TASK_KEY)) pairs.set(`${m[1]}-${m[2]}`, { key: m[1], number: Number(m[2]) });
  if (!pairs.size) return {};
  const keys = [...new Set([...pairs.values()].map((p) => p.key))];
  const numbers = [...new Set([...pairs.values()].map((p) => p.number))];
  const rows = await db
    .select({ id: tasks.id, title: tasks.title, status: tasks.status, number: tasks.number, key: projects.key })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(inArray(projects.key, keys), inArray(tasks.number, numbers)));
  const out: Record<string, TaskRef> = {};
  for (const r of rows) if (pairs.has(`${r.key}-${r.number}`)) out[`${r.key}-${r.number}`] = { id: r.id, title: r.title, status: r.status };
  return out;
}

export async function getPeople() {
  return db.select({ id: users.id, name: users.name }).from(users).orderBy(users.name);
}

/** People named in a message: "@Ravi" (first name or full name without spaces), "@here"/"@channel" for everyone. */
export function mentionedIds(body: string, people: { id: string; name: string }[], exceptId: string) {
  const words = [...body.matchAll(/@([\p{L}\p{N}._-]+)/gu)].map((m) => m[1].toLowerCase());
  if (!words.length) return [];
  const everyone = words.some((w) => w === "here" || w === "channel" || w === "everyone");
  return people
    .filter((p) => p.id !== exceptId)
    .filter((p) => {
      if (everyone) return true;
      const first = p.name.split(" ")[0].toLowerCase();
      const full = p.name.replace(/\s+/g, "").toLowerCase();
      return words.includes(first) || words.includes(full);
    })
    .map((p) => p.id);
}

/** Everyone in a thread (who started it or replied), to tell them about a new reply. */
export async function threadPeople(rootId: string) {
  const rows = await db
    .selectDistinct({ id: messages.authorId })
    .from(messages)
    .where(and(or(eq(messages.id, rootId), eq(messages.parentId, rootId)), sql`${messages.authorId} is not null`));
  return rows.map((r) => r.id!);
}


export type ChatDigestItem = {
  id: string;
  parentId: string | null;
  channelId: string;
  channelName: string;
  authorName: string | null;
  body: string;
  createdAt: Date;
  mentionsMe: boolean;
};

/**
 * For My work: the newest unread messages by others across channels (thread replies too),
 * with the ones that mention you first, plus the total unread count.
 */
export async function getChatDigest(user: { id: string; name: string }, limit = 5) {
  const rows = await db
    .select({
      id: messages.id,
      parentId: messages.parentId,
      channelId: messages.channelId,
      channelName: channels.name,
      authorName: users.name,
      body: messages.body,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .innerJoin(channels, and(eq(channels.id, messages.channelId), eq(channels.archived, false)))
    .leftJoin(users, eq(users.id, messages.authorId))
    .leftJoin(channelReads, and(eq(channelReads.channelId, messages.channelId), eq(channelReads.userId, user.id)))
    .where(and(sql`${messages.authorId} is distinct from ${user.id}`, sql`${messages.createdAt} > coalesce(${channelReads.readAt}, 'epoch')`))
    .orderBy(desc(messages.createdAt))
    .limit(200);
  const items: ChatDigestItem[] = rows.map((r) => ({ ...r, mentionsMe: mentionedIds(r.body, [user], "").length > 0 }));
  const shown = [...items.filter((i) => i.mentionsMe), ...items.filter((i) => !i.mentionsMe)].slice(0, limit);
  const channelCount = new Set(items.map((i) => i.channelId)).size;
  return { total: items.length, channelCount, items: shown };
}
