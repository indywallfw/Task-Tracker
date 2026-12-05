import "server-only";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { channelMembers, channelReads, channels, db, messageReads, messages, projects, tasks, users } from "@/db";

/**
 * Team chat: channels with threads, and 1:1 direct messages (a channel of kind "dm").
 * Both are members-only: you see a conversation only if channel_members lists you.
 * New messages arrive by the page re-checking every few seconds.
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
    .innerJoin(channelMembers, and(eq(channelMembers.channelId, channels.id), eq(channelMembers.userId, userId)))
    .leftJoin(channelReads, and(eq(channelReads.channelId, channels.id), eq(channelReads.userId, userId)))
    .where(and(eq(channels.archived, false), eq(channels.kind, "channel")))
    .orderBy(asc(channels.name));
  return rows;
}

/** The channels and direct messages this person is in. */
function visibleTo(userId: string) {
  return sql`exists (select 1 from ${channelMembers} where ${channelMembers.channelId} = ${channels.id} and ${channelMembers.userId} = ${userId})`;
}

/** Whether this person is in the channel or direct message. */
export async function canSee(userId: string, channel: { id: string }) {
  const [m] = await db
    .select({ id: channelMembers.userId })
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, channel.id), eq(channelMembers.userId, userId)));
  return !!m;
}

export type DirectRow = { userId: string; name: string; channelId: string | null; unread: number; lastAt: Date | null };

/**
 * Everyone else on the team, for the Direct messages list: the conversation with them if
 * there is one, its unread count and last message. Unread first, then most recent, then by name.
 */
export async function getDirects(userId: string): Promise<DirectRow[]> {
  const other = alias(channelMembers, "other");
  const mine = alias(channelMembers, "mine");
  const [people, convos] = await Promise.all([
    getPeople(),
    db
      .select({
        channelId: channels.id,
        otherId: other.userId,
        lastAt: sql<Date | null>`(select max(${messages.createdAt}) from ${messages} where ${messages.channelId} = ${channels.id})`.mapWith(
          (v) => (v ? new Date(v) : null),
        ),
        unread: sql<number>`(select count(*)::int from ${messages} where ${messages.channelId} = ${channels.id}
          and ${messages.authorId} is distinct from ${userId}
          and ${messages.createdAt} > coalesce((select ${channelReads.readAt} from ${channelReads}
            where ${channelReads.channelId} = ${channels.id} and ${channelReads.userId} = ${userId}), 'epoch'))`,
      })
      .from(mine)
      .innerJoin(channels, and(eq(channels.id, mine.channelId), eq(channels.kind, "dm")))
      .innerJoin(other, and(eq(other.channelId, channels.id), sql`${other.userId} <> ${userId}`))
      .where(eq(mine.userId, userId)),
  ]);
  const byOther = new Map(convos.map((c) => [c.otherId, c]));
  return people
    .filter((p) => p.id !== userId)
    .map((p) => {
      const c = byOther.get(p.id);
      return { userId: p.id, name: p.name, channelId: c?.channelId ?? null, unread: c?.unread ?? 0, lastAt: c?.lastAt ?? null };
    })
    .sort(
      (a, b) =>
        Number(b.unread > 0) - Number(a.unread > 0) ||
        (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0) ||
        a.name.localeCompare(b.name),
    );
}

/** The direct message between two people, made the first time either opens it. */
export async function dmWith(userId: string, otherId: string) {
  const [a, b] = [userId, otherId].sort();
  const name = `dm:${a}:${b}`;
  await db.insert(channels).values({ name, kind: "dm", createdById: userId }).onConflictDoNothing({ target: channels.name });
  const [c] = await db.select({ id: channels.id }).from(channels).where(eq(channels.name, name));
  await db
    .insert(channelMembers)
    .values([
      { channelId: c.id, userId: a },
      { channelId: c.id, userId: b },
    ])
    .onConflictDoNothing();
  return c.id;
}

/** The other person in a direct message. */
export async function dmOther(channelId: string, userId: string) {
  const [o] = await db
    .select({ id: users.id, name: users.name })
    .from(channelMembers)
    .innerJoin(users, eq(users.id, channelMembers.userId))
    .where(and(eq(channelMembers.channelId, channelId), sql`${channelMembers.userId} <> ${userId}`));
  return o ?? null;
}

/**
 * Marks a conversation read up to now. Messages by others that arrived since the last read get
 * a first-read time (the read receipt); one statement, so nothing slips between the two.
 */
export async function markRead(userId: string, channelId: string) {
  await db.execute(sql`
    with prev as (
      select ${channelReads.readAt} as at from ${channelReads}
      where ${channelReads.userId} = ${userId} and ${channelReads.channelId} = ${channelId}
    ), seen as (
      insert into ${messageReads} (message_id, user_id, read_at)
      select ${messages.id}, ${userId}, now() from ${messages}
      where ${messages.channelId} = ${channelId}
        and ${messages.authorId} is distinct from ${userId}
        and ${messages.createdAt} > coalesce((select at from prev), 'epoch')
        and ${messages.createdAt} <= now()
      on conflict do nothing
    )
    insert into ${channelReads} (user_id, channel_id, read_at) values (${userId}, ${channelId}, now())
    on conflict (user_id, channel_id) do update set read_at = now()`);
}

export type ReadReceipt = { name: string; at: Date };

/** Who has read each of these messages, and when they first did. */
export async function getReads(messageIds: string[]): Promise<Record<string, ReadReceipt[]>> {
  if (!messageIds.length) return {};
  const rows = await db
    .select({ messageId: messageReads.messageId, name: users.name, at: messageReads.readAt })
    .from(messageReads)
    .innerJoin(users, eq(users.id, messageReads.userId))
    .where(inArray(messageReads.messageId, messageIds))
    .orderBy(asc(messageReads.readAt));
  const out: Record<string, ReadReceipt[]> = {};
  for (const r of rows) (out[r.messageId] ??= []).push({ name: r.name, at: r.at });
  return out;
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

export type TaskSuggestion = { key: string; title: string; status: string };

/**
 * Tasks for the composer's dropdown. "IWQA" or "iwqa-3" matches by key and number; "#firewall ipv6"
 * (title words, any order) matches by title. Open tasks first, then the newest.
 */
export async function suggestTasks(q: string): Promise<TaskSuggestion[]> {
  const ref = sql<string>`${projects.key} || '-' || ${tasks.number}`;
  const byKey = /^([A-Za-z][A-Za-z0-9]{1,9})(?:-(\d{0,6}))?$/.exec(q);
  const words = q.startsWith("#") ? q.slice(1).trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5) : [];
  if (!byKey && !words.length) return [];
  const where = byKey
    ? and(
        sql`${projects.key} ilike ${byKey[1].replace(/[%_]/g, "") + "%"}`,
        byKey[2] ? sql`${tasks.number}::text like ${byKey[2] + "%"}` : undefined,
      )
    : and(...words.map((w) => sql`${tasks.title} ilike ${"%" + w.replace(/[%_\\]/g, "") + "%"}`));
  return db
    .select({ key: ref, title: tasks.title, status: tasks.status })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(projects.archived, false), where))
    .orderBy(
      ...(byKey?.[2]
        ? // "IWQA-3": IWQA-3 first, then IWQA-30…, closest numbers first, done ones last
          [sql`length(${tasks.number}::text)`, sql`(${tasks.status} = 'done')`, asc(tasks.number)]
        : // a key or title words: open tasks first, recently touched first
          [sql`(${tasks.status} = 'done')`, desc(tasks.updatedAt)]),
    )
    .limit(8);
}

export async function getPeople() {
  return db.select({ id: users.id, name: users.name }).from(users).orderBy(users.name);
}

/** Everyone who can be added to a channel: active accounts. */
export async function getActivePeople() {
  return db.select({ id: users.id, name: users.name }).from(users).where(eq(users.active, true)).orderBy(users.name);
}

/** Who's in a channel, by name. */
export async function getMembers(channelId: string) {
  return db
    .select({ id: users.id, name: users.name })
    .from(channelMembers)
    .innerJoin(users, eq(users.id, channelMembers.userId))
    .where(eq(channelMembers.channelId, channelId))
    .orderBy(asc(users.name));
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


/**
 * For the top strip: unread messages by others, how many are for you (a direct message, or a mention or @here),
 * and the channel with the newest unread message so the icon can open it.
 */
export async function chatCounts(user: { id: string; name: string }) {
  const rows = await db
    .select({ channelId: messages.channelId, body: messages.body, kind: channels.kind })
    .from(messages)
    .innerJoin(channels, and(eq(channels.id, messages.channelId), eq(channels.archived, false), visibleTo(user.id)))
    .leftJoin(channelReads, and(eq(channelReads.channelId, messages.channelId), eq(channelReads.userId, user.id)))
    .where(and(sql`${messages.authorId} is distinct from ${user.id}`, sql`${messages.createdAt} > coalesce(${channelReads.readAt}, 'epoch')`))
    .orderBy(desc(messages.createdAt))
    .limit(500);
  return {
    unread: rows.length,
    // "for you": direct messages, and channel messages that mention you
    mentions: rows.filter((r) => r.kind === "dm" || mentionedIds(r.body, [user], "").length > 0).length,
    channelId: rows[0]?.channelId ?? null,
  };
}
