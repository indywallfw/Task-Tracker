"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { channelMembers, channelReads, channels, db, messages, users } from "@/db";
import { requireUser } from "@/lib/auth";
import { canSee, channelSlug, dmOther, getMembers, markRead, mentionedIds, suggestTasks, threadPeople, type TaskSuggestion } from "@/lib/chat";
import { notifyUsers } from "@/lib/push";

type State = { ok?: string; error?: string } | undefined;

const postSchema = z.object({
  channelId: z.uuid(),
  parentId: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  body: z.string().trim().min(1, "Type a message first.").max(8000, "That message is too long."),
});

export async function postMessage(_: State, formData: FormData): Promise<State> {
  const user = await requireUser();
  const parsed = postSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { channelId, parentId, body } = parsed.data;
  const [ch] = await db.select({ id: channels.id, name: channels.name, archived: channels.archived, kind: channels.kind }).from(channels).where(eq(channels.id, channelId));
  if (!ch || ch.archived || !(await canSee(user.id, ch))) return { error: "That conversation is gone." };
  let rootId: string | undefined;
  if (parentId) {
    // replies always hang off the top-level message
    const [p] = await db.select({ id: messages.id, parentId: messages.parentId, channelId: messages.channelId }).from(messages).where(eq(messages.id, parentId));
    if (!p || p.channelId !== channelId) return { error: "That thread is gone." };
    rootId = p.parentId ?? p.id;
  }
  const [m] = await db.insert(messages).values({ channelId, parentId: rootId ?? null, authorId: user.id, body }).returning({ id: messages.id });
  await markRead(user.id, channelId);

  const preview = body.replace(/\s+/g, " ").slice(0, 140);
  const first = user.name.split(" ")[0];

  // a direct message always tells the other person
  if (ch.kind === "dm") {
    const other = await dmOther(channelId, user.id);
    if (other) {
      const url = rootId ? `/chat/${channelId}?thread=${rootId}` : `/chat/${channelId}#m-${m.id}`;
      await notifyUsers([other.id], "comments", { title: user.name, body: preview, url, tag: `dm-${channelId}` });
    }
    revalidatePath(`/chat/${channelId}`);
    revalidatePath("/chat", "layout");
    return { ok: "Sent." };
  }

  // push: members @mentioned (@here = every member), and for a reply members already in the thread
  const people = await getMembers(channelId);
  const inChannel = new Set(people.map((p) => p.id));
  const mentioned = new Set(mentionedIds(body, people, user.id));
  const inThread = rootId ? (await threadPeople(rootId)).filter((id) => id !== user.id && !mentioned.has(id) && inChannel.has(id)) : [];
  const url = rootId ? `/chat/${channelId}?thread=${rootId}` : `/chat/${channelId}#m-${m.id}`;
  if (mentioned.size) {
    await notifyUsers([...mentioned], "comments", { title: `${first} mentioned you in #${ch.name}`, body: preview, url, tag: `chat-${m.id}` });
  }
  if (inThread.length) {
    await notifyUsers(inThread, "comments", { title: `${first} replied in a thread in #${ch.name}`, body: preview, url, tag: `thread-${rootId}` });
  }
  revalidatePath(`/chat/${channelId}`);
  revalidatePath("/chat", "layout");
  return { ok: "Sent." };
}

/** Tasks matching what's being typed in the message box (a key like IWQA-3, or #title words). */
export async function findTasks(q: string): Promise<TaskSuggestion[]> {
  await requireUser();
  return suggestTasks(String(q).slice(0, 80));
}

export async function editMessage(formData: FormData) {
  const user = await requireUser();
  const id = z.uuid().parse(formData.get("id"));
  const body = z.string().trim().min(1).max(8000).parse(formData.get("body"));
  const [m] = await db
    .update(messages)
    .set({ body, editedAt: new Date() })
    .where(and(eq(messages.id, id), eq(messages.authorId, user.id)))
    .returning({ channelId: messages.channelId });
  if (m) revalidatePath(`/chat/${m.channelId}`);
}

/** Deletes your own message (and its thread, if it started one). */
export async function deleteMessage(formData: FormData) {
  const user = await requireUser();
  const id = z.uuid().parse(formData.get("id"));
  const [m] = await db.delete(messages).where(and(eq(messages.id, id), eq(messages.authorId, user.id))).returning({ channelId: messages.channelId });
  if (m) revalidatePath(`/chat/${m.channelId}`);
}

/** Active people among these ids, other than me. */
async function activeIds(ids: string[], meId: string) {
  const clean = [...new Set(ids)].filter((id) => z.uuid().safeParse(id).success && id !== meId);
  if (!clean.length) return [];
  const rows = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, clean), eq(users.active, true)));
  return rows.map((r) => r.id);
}

/** Puts people in a channel. History stays readable but doesn't count as unread for them. */
async function addToChannel(channelId: string, ids: string[]) {
  if (!ids.length) return [];
  const added = await db
    .insert(channelMembers)
    .values(ids.map((userId) => ({ channelId, userId })))
    .onConflictDoNothing()
    .returning({ id: channelMembers.userId });
  if (added.length) {
    await db
      .insert(channelReads)
      .values(added.map((a) => ({ userId: a.id, channelId, readAt: new Date() })))
      .onConflictDoNothing();
  }
  return added.map((a) => a.id);
}

export async function createChannel(_: State, formData: FormData): Promise<State> {
  const user = await requireUser();
  const name = channelSlug(String(formData.get("name") ?? ""));
  if (!name) return { error: "Give the channel a name." };
  const topic = String(formData.get("topic") ?? "").trim().slice(0, 200);
  const [existing] = await db.select({ id: channels.id, archived: channels.archived }).from(channels).where(eq(channels.name, name));
  // an archived channel comes back only for someone who was in it; its history isn't anyone else's to see
  if (existing && !(existing.archived && (await canSee(user.id, existing)))) return { error: `#${name} is taken. Try another name.` };
  let id = existing?.id;
  if (existing) await db.update(channels).set({ archived: false }).where(eq(channels.id, existing.id));
  else [{ id }] = await db.insert(channels).values({ name, topic, createdById: user.id }).returning({ id: channels.id });
  await db.insert(channelMembers).values({ channelId: id!, userId: user.id }).onConflictDoNothing();
  const added = await addToChannel(id!, await activeIds(formData.getAll("member").map(String), user.id));
  if (added.length) {
    await notifyUsers(added, "comments", { title: `${user.name.split(" ")[0]} added you to #${name}`, body: topic || "New channel", url: `/chat/${id}`, tag: `joined-${id}` });
  }
  revalidatePath("/chat", "layout");
  redirect(`/chat/${id}`);
}

/** The channel, if it's a channel (not a DM) and I'm in it. */
async function myChannel(userId: string, channelId: string) {
  const [ch] = await db
    .select({ id: channels.id, name: channels.name, createdById: channels.createdById })
    .from(channels)
    .where(and(eq(channels.id, channelId), eq(channels.kind, "channel"), eq(channels.archived, false)));
  return ch && (await canSee(userId, ch)) ? ch : null;
}

/** Any member can bring people into a channel. */
export async function addMembers(formData: FormData) {
  const user = await requireUser();
  const ch = await myChannel(user.id, z.uuid().parse(formData.get("channelId")));
  if (!ch) return;
  const added = await addToChannel(ch.id, await activeIds(formData.getAll("member").map(String), user.id));
  if (added.length) {
    await notifyUsers(added, "comments", { title: `${user.name.split(" ")[0]} added you to #${ch.name}`, body: "Open the channel to catch up.", url: `/chat/${ch.id}`, tag: `joined-${ch.id}` });
  }
  revalidatePath("/chat", "layout");
}

/** Takes someone out of a channel: anyone can leave; the channel's creator or an admin can remove others. */
export async function removeMember(formData: FormData) {
  const user = await requireUser();
  const ch = await myChannel(user.id, z.uuid().parse(formData.get("channelId")));
  const who = z.uuid().parse(formData.get("userId"));
  if (!ch) return;
  const leaving = who === user.id;
  if (!leaving && ch.createdById !== user.id && user.role !== "admin") return;
  await db.delete(channelMembers).where(and(eq(channelMembers.channelId, ch.id), eq(channelMembers.userId, who)));
  await db.delete(channelReads).where(and(eq(channelReads.channelId, ch.id), eq(channelReads.userId, who)));
  revalidatePath("/chat", "layout");
  if (leaving) redirect(formData.get("back") === "/panel/chat" ? "/panel/chat" : "/chat");
}

export async function updateChannel(formData: FormData) {
  const user = await requireUser();
  const ch = await myChannel(user.id, z.uuid().parse(formData.get("id")));
  if (!ch) return;
  const topic = String(formData.get("topic") ?? "").trim().slice(0, 200);
  const archive = formData.get("archive") === "1";
  await db
    .update(channels)
    .set(archive ? { archived: true } : { topic })
    .where(eq(channels.id, ch.id));
  revalidatePath("/chat", "layout");
  if (archive) redirect("/chat");
}
