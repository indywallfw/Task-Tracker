"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { channels, db, messages } from "@/db";
import { requireUser } from "@/lib/auth";
import { canSee, channelSlug, dmOther, getPeople, markRead, mentionedIds, threadPeople } from "@/lib/chat";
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

  // push: people @mentioned, and for a reply everyone already in the thread
  const people = await getPeople();
  const mentioned = new Set(mentionedIds(body, people, user.id));
  const inThread = rootId ? (await threadPeople(rootId)).filter((id) => id !== user.id && !mentioned.has(id)) : [];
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

export async function createChannel(_: State, formData: FormData): Promise<State> {
  const user = await requireUser();
  const name = channelSlug(String(formData.get("name") ?? ""));
  if (!name) return { error: "Give the channel a name." };
  const topic = String(formData.get("topic") ?? "").trim().slice(0, 200);
  const [existing] = await db.select({ id: channels.id, archived: channels.archived }).from(channels).where(eq(channels.name, name));
  let id = existing?.id;
  if (existing?.archived) await db.update(channels).set({ archived: false }).where(eq(channels.id, existing.id));
  else if (existing) return { error: `#${name} already exists.` };
  if (!id) [{ id }] = await db.insert(channels).values({ name, topic, createdById: user.id }).returning({ id: channels.id });
  revalidatePath("/chat", "layout");
  redirect(`/chat/${id}`);
}

export async function updateChannel(formData: FormData) {
  await requireUser();
  const id = z.uuid().parse(formData.get("id"));
  const topic = String(formData.get("topic") ?? "").trim().slice(0, 200);
  const archive = formData.get("archive") === "1";
  await db
    .update(channels)
    .set(archive ? { archived: true } : { topic })
    .where(and(eq(channels.id, id), eq(channels.kind, "channel")));
  revalidatePath("/chat", "layout");
  if (archive) redirect("/chat");
}
