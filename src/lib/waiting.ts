import "server-only";
import { eq } from "drizzle-orm";
import { comments, db, projects, tasks, users } from "@/db";
import { notifyUsers } from "@/lib/push";

/**
 * "Waiting on @person": the task is blocked until that teammate does something (reason says what).
 * Each change is noted in the task's comments, and the person is told someone is waiting on them.
 * personId null clears it. Done tasks keep the value but nothing shows it.
 */
export async function setWaiting(taskId: string, personId: string | null, reason: string, actorId: string) {
  const why = reason.trim().replace(/\s+/g, " ").slice(0, 200);
  const [t] = await db
    .select({ number: tasks.number, title: tasks.title, waitingOnId: tasks.waitingOnId, waitingFor: tasks.waitingFor, key: projects.key })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(eq(tasks.id, taskId));
  if (!t) return null;
  if (t.waitingOnId === personId && (personId === null || t.waitingFor === why)) return t;

  await db
    .update(tasks)
    .set({
      waitingOnId: personId,
      waitingFor: personId ? why : "",
      // a new reason for the same person keeps the original "since"
      ...(personId !== t.waitingOnId && { waitingSince: personId ? new Date() : null }),
    })
    .where(eq(tasks.id, taskId));

  const nameOf = async (id: string | null) =>
    id ? ((await db.select({ name: users.name }).from(users).where(eq(users.id, id)))[0]?.name ?? "someone") : "";
  const [who, actor] = await Promise.all([nameOf(personId ?? t.waitingOnId), nameOf(actorId)]);
  const note = personId ? `Waiting on ${who}${why ? `: ${why}` : ""}` : `No longer waiting on ${who}`;
  await db.insert(comments).values({ taskId, authorId: actorId, body: note });

  if (personId && personId !== actorId) {
    await notifyUsers([personId], "assigned", {
      title: `${actor} is waiting on you for ${t.key}-${t.number}`,
      body: why || t.title,
      url: `/tasks/${taskId}`,
      tag: `waiting-${taskId}`,
    });
  }
  return t;
}
