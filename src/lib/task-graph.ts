import "server-only";
import { and, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { comments, db, githubCommits, projects, taskContributors, taskDependencies, tasks, todos, users } from "@/db";
import { CLOSED_STATUSES, formatDate, isClosed } from "@/lib/constants";
import { notifyUsers } from "@/lib/push";
import { syncTaskTodos } from "@/lib/sprint-todos";

/**
 * Sub-tasks, dependencies, contributors and the "blocked" / "stale" rules.
 * Used by the task page, the board, the Claude connector and anything else that changes status.
 */

/** SQL condition: the task is still open (not completed, not stale). */
export const openTask = () => notInArray(tasks.status, [...CLOSED_STATUSES]);

/** Finds a task by its reference (e.g. "OPS-12", or an old alias like "IW-6"). */
export async function findTaskByRef(ref: string) {
  const m = ref.trim().toUpperCase().match(/^([A-Z][A-Z0-9]{1,5})-(\d{1,7})$/);
  if (!m) return null;
  const [byNumber] = await db
    .select({ id: tasks.id, parentId: tasks.parentId, projectId: tasks.projectId })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(projects.key, m[1]), eq(tasks.number, Number(m[2]))));
  if (byNumber) return byNumber;
  const [byAlias] = await db
    .select({ id: tasks.id, parentId: tasks.parentId, projectId: tasks.projectId })
    .from(tasks)
    .where(sql`${`${m[1]}-${m[2]}`} = any(${tasks.aliases})`);
  return byAlias ?? null;
}

const refOf = (t: { key: string; number: number }) => `${t.key}-${t.number}`;

async function note(taskId: string, actorId: string | null, body: string) {
  await db.insert(comments).values({ taskId, authorId: actorId, body });
}

/** Open sub-tasks of a task (a parent can't be completed while any remain). */
export async function openSubtaskCount(taskId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(eq(tasks.parentId, taskId), openTask()));
  return r?.n ?? 0;
}

/** Error text if this status change isn't allowed, else null. */
export async function checkStatusChange(taskId: string, status: string) {
  if (status !== "done") return null;
  const n = await openSubtaskCount(taskId);
  return n ? `Finish or mark stale its ${n} open sub-task${n === 1 ? "" : "s"} first.` : null;
}

/**
 * "taskId can't start until dependsOnId is done". Refuses self-links and loops
 * (dependsOnId already waiting, directly or further down, on taskId).
 */
export async function addDependency(taskId: string, dependsOnId: string, actorId: string): Promise<{ error?: string }> {
  if (taskId === dependsOnId) return { error: "A task can't depend on itself." };
  const loop = await db.execute<{ found: number }>(sql`
    with recursive chain(id) as (
      select ${taskDependencies.dependsOnId} from ${taskDependencies} where ${taskDependencies.taskId} = ${dependsOnId}
      union
      select d.depends_on_id from task_dependencies d join chain c on d.task_id = c.id
    )
    select 1 as found from chain where id = ${taskId} limit 1`);
  if (loop.length) return { error: "That would make a loop: the other task already waits on this one." };
  const inserted = await db
    .insert(taskDependencies)
    .values({ taskId, dependsOnId, createdById: actorId })
    .onConflictDoNothing()
    .returning();
  if (inserted.length) {
    const [other] = await db
      .select({ number: tasks.number, key: projects.key })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(eq(tasks.id, dependsOnId));
    if (other) await note(taskId, actorId, `Depends on ${refOf(other)}`);
  }
  return {};
}

export async function removeDependency(taskId: string, dependsOnId: string, actorId: string) {
  const gone = await db
    .delete(taskDependencies)
    .where(and(eq(taskDependencies.taskId, taskId), eq(taskDependencies.dependsOnId, dependsOnId)))
    .returning();
  if (!gone.length) return;
  const [other] = await db
    .select({ number: tasks.number, key: projects.key })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(eq(tasks.id, dependsOnId));
  if (other) await note(taskId, actorId, `No longer depends on ${refOf(other)}`);
}

/**
 * After tasks close (completed or stale): any task that was waiting on them and now has nothing
 * left to wait for is unblocked, and its owner hears about it.
 */
export async function releaseDependents(closedIds: string[], actorId?: string) {
  if (!closedIds.length) return;
  try {
    const dependents = await db
      .selectDistinct({ id: tasks.id, number: tasks.number, title: tasks.title, assigneeId: tasks.assigneeId, key: projects.key })
      .from(taskDependencies)
      .innerJoin(tasks, eq(tasks.id, taskDependencies.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(inArray(taskDependencies.dependsOnId, closedIds), openTask()));
    for (const d of dependents) {
      const [left] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(taskDependencies)
        .innerJoin(tasks, eq(tasks.id, taskDependencies.dependsOnId))
        .where(and(eq(taskDependencies.taskId, d.id), openTask()));
      if (left?.n) continue;
      await note(d.id, null, "Unblocked: everything it depends on is finished.");
      if (d.assigneeId && d.assigneeId !== actorId) {
        await notifyUsers([d.assigneeId], "assigned", {
          title: `${refOf(d)} is unblocked`,
          body: d.title,
          url: `/tasks/${d.id}`,
          tag: `unblocked-${d.id}`,
        });
      }
    }
  } catch (e) {
    console.error("releaseDependents failed", e);
  }
}

/** Status columns to set: completedAt only for completed; staleReason cleared when it reopens. */
export function statusColumns(status: string, staleReason?: string) {
  return {
    status: status as (typeof tasks.$inferSelect)["status"],
    completedAt: status === "done" ? new Date() : null,
    ...(status === "stale" ? { staleReason: (staleReason ?? "").trim().slice(0, 300) } : { staleReason: "" }),
  };
}

/** Notes a status change worth keeping in the history (going stale, with its reason). */
export async function noteStatus(taskId: string, status: string, actorId: string, staleReason?: string) {
  if (status === "stale") await note(taskId, actorId, `Marked stale${staleReason?.trim() ? `: ${staleReason.trim()}` : ""}`);
}

/** Sets who works on the task besides its owner. New contributors are told. */
export async function setContributors(taskId: string, userIds: string[], actorId: string) {
  const want = [...new Set(userIds)];
  const have = (await db.select({ u: taskContributors.userId }).from(taskContributors).where(eq(taskContributors.taskId, taskId))).map((r) => r.u);
  const add = want.filter((u) => !have.includes(u));
  const drop = have.filter((u) => !want.includes(u));
  if (drop.length) await db.delete(taskContributors).where(and(eq(taskContributors.taskId, taskId), inArray(taskContributors.userId, drop)));
  if (add.length) await db.insert(taskContributors).values(add.map((userId) => ({ taskId, userId }))).onConflictDoNothing();
  if (!add.length && !drop.length) return;
  const names = new Map(
    (await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...add, ...drop, actorId]))).map((u) => [u.id, u.name]),
  );
  const parts = [
    add.length && `Added ${add.map((u) => names.get(u)).join(", ")}`,
    drop.length && `Removed ${drop.map((u) => names.get(u)).join(", ")}`,
  ].filter(Boolean);
  await note(taskId, actorId, `Contributors: ${parts.join("; ")}`);
  const [t] = await db
    .select({ number: tasks.number, title: tasks.title, key: projects.key })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(eq(tasks.id, taskId));
  const tell = add.filter((u) => u !== actorId);
  if (t && tell.length) {
    await notifyUsers(tell, "assigned", {
      title: `${names.get(actorId) ?? "Someone"} added you to ${refOf(t)}`,
      body: t.title,
      url: `/tasks/${taskId}`,
      tag: `task-${taskId}`,
    });
  }
}

/** Blocked by something outside the team; "" clears it. Noted in the history. */
export async function setBlockedReason(taskId: string, reason: string, actorId: string) {
  const why = reason.trim().replace(/\s+/g, " ").slice(0, 200);
  const [t] = await db.select({ r: tasks.blockedReason }).from(tasks).where(eq(tasks.id, taskId));
  if (!t || t.r === why) return;
  await db
    .update(tasks)
    .set({ blockedReason: why, ...(why ? (!t.r && { blockedSince: new Date() }) : { blockedSince: null }) })
    .where(eq(tasks.id, taskId));
  await note(taskId, actorId, why ? `Blocked: ${why}` : `No longer blocked${t.r ? ` (${t.r})` : ""}`);
}

/**
 * Due date changes: moving an existing due date needs a reason, which goes in the history
 * with the old and new dates. Setting a first due date (or clearing one) doesn't.
 * Returns an error message, or null when the change may go ahead.
 */
export async function checkDueDateChange(taskId: string, next: string | null, reason: string, actorId: string) {
  const [t] = await db.select({ due: tasks.dueDate, status: tasks.status }).from(tasks).where(eq(tasks.id, taskId));
  if (!t || t.due === next) return null;
  const why = reason.trim().replace(/\s+/g, " ").slice(0, 300);
  if (t.due && next && !why && !isClosed(t.status)) return "Say why the due date is moving.";
  const body = !t.due
    ? `Due date set to ${formatDate(next)}`
    : !next
      ? `Due date ${formatDate(t.due)} removed${why ? `: ${why}` : ""}`
      : `Due date moved ${formatDate(t.due)} → ${formatDate(next)}${why ? `: ${why}` : ""}`;
  await note(taskId, actorId, body);
  return null;
}

/**
 * Merges a duplicate task into the one to keep. The keeper gets the duplicate's comments,
 * sub-tasks, dependencies (both ways), contributors (and its owner, if different), logged hours,
 * reminders, linked commits and its description (added under a note); its old number becomes an
 * alias of the keeper. The duplicate isn't deleted: it's closed as stale, "Merged into …".
 */
export async function mergeTasks(duplicateId: string, keepId: string, actorId: string): Promise<{ error?: string; ref?: string }> {
  if (duplicateId === keepId) return { error: "That's the same task." };
  const load = (id: string) =>
    db
      .select({ t: tasks, key: projects.key })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(eq(tasks.id, id))
      .then((r) => r[0]);
  const [dup, keep] = await Promise.all([load(duplicateId), load(keepId)]);
  if (!dup || !keep) return { error: "Task not found." };
  const dupRef = refOf({ key: dup.key, number: dup.t.number });
  const keepRef = refOf({ key: keep.key, number: keep.t.number });
  if (dup.t.mergedIntoId) return { error: `${dupRef} was already merged.` };
  if (keep.t.mergedIntoId) return { error: `${keepRef} was merged into another task; merge into that one instead.` };
  if (keep.t.parentId === duplicateId) return { error: `${keepRef} is a sub-task of ${dupRef}; merge the other way round.` };
  const dupSubs = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.parentId, duplicateId));
  if (dupSubs.length && keep.t.projectId !== dup.t.projectId)
    return { error: `${dupRef} has sub-tasks, which must stay in their project; merge it into a task in the same project.` };
  if (dupSubs.length && keep.t.parentId) return { error: `${dupRef} has sub-tasks and ${keepRef} is itself a sub-task, so they can't move there.` };

  await db.transaction(async (tx) => {
    // history and reminders move over; the merge itself is noted on both
    await tx.update(comments).set({ taskId: keepId }).where(eq(comments.taskId, duplicateId));
    await tx.update(todos).set({ taskId: keepId }).where(and(eq(todos.taskId, duplicateId), or(isNull(todos.source), ne(todos.source, "sprint"))));
    await tx.execute(sql`
      insert into github_commits (task_id, sha, created_at)
      select ${keepId}, sha, created_at from github_commits where task_id = ${duplicateId}
      on conflict do nothing`);
    await tx.delete(githubCommits).where(eq(githubCommits.taskId, duplicateId));
    // sub-tasks: under the keeper (in its project, they keep their own numbers)
    if (dupSubs.length) await tx.update(tasks).set({ parentId: keepId }).where(eq(tasks.parentId, duplicateId));
    // dependencies both ways, re-pointed at the keeper; never a self-link
    await tx.execute(sql`
      insert into task_dependencies (task_id, depends_on_id, created_by_id, created_at)
      select ${keepId}, depends_on_id, created_by_id, created_at from task_dependencies
      where task_id = ${duplicateId} and depends_on_id <> ${keepId}
      on conflict do nothing`);
    await tx.execute(sql`
      insert into task_dependencies (task_id, depends_on_id, created_by_id, created_at)
      select task_id, ${keepId}, created_by_id, created_at from task_dependencies
      where depends_on_id = ${duplicateId} and task_id <> ${keepId}
      on conflict do nothing`);
    await tx.delete(taskDependencies).where(sql`${taskDependencies.taskId} = ${duplicateId} or ${taskDependencies.dependsOnId} = ${duplicateId}`);
    // people: the duplicate's owner and contributors help on the keeper
    const helpers = new Set(
      (await tx.select({ u: taskContributors.userId }).from(taskContributors).where(eq(taskContributors.taskId, duplicateId))).map((r) => r.u),
    );
    if (dup.t.assigneeId) helpers.add(dup.t.assigneeId);
    if (keep.t.assigneeId) helpers.delete(keep.t.assigneeId);
    if (helpers.size) await tx.insert(taskContributors).values([...helpers].map((userId) => ({ taskId: keepId, userId }))).onConflictDoNothing();
    await tx.delete(taskContributors).where(eq(taskContributors.taskId, duplicateId));

    const desc = dup.t.description.replace(/<p><\/p>/g, "").trim();
    await tx
      .update(tasks)
      .set({
        // the duplicate's number (and its old ones) still find the keeper
        aliases: [...new Set([...keep.t.aliases, dupRef, ...dup.t.aliases])],
        description: desc ? `${keep.t.description}<p><strong>From ${dupRef}:</strong></p>${desc}` : keep.t.description,
        actualHours: dup.t.actualHours ? (keep.t.actualHours ?? 0) + dup.t.actualHours : keep.t.actualHours,
        // fill gaps from the duplicate, keep everything the keeper already has
        assigneeId: keep.t.assigneeId ?? dup.t.assigneeId,
        dueDate: keep.t.dueDate ?? dup.t.dueDate,
        startDate: keep.t.startDate ?? dup.t.startDate,
        estimateHours: keep.t.estimateHours ?? dup.t.estimateHours,
        leadId: keep.t.leadId ?? dup.t.leadId,
        linkedDocId: keep.t.linkedDocId ?? dup.t.linkedDocId,
        releaseId: keep.t.releaseId ?? dup.t.releaseId,
        sprintId: keep.t.sprintId ?? dup.t.sprintId,
      })
      .where(eq(tasks.id, keepId));
    await tx
      .update(tasks)
      .set({
        mergedIntoId: keepId,
        ...statusColumns("stale", `Merged into ${keepRef}`),
        description: "",
        waitingOnId: null,
        waitingFor: "",
        waitingSince: null,
        blockedReason: "",
        blockedSince: null,
      })
      .where(eq(tasks.id, duplicateId));
    await tx.insert(comments).values([
      { taskId: keepId, authorId: actorId, body: `Merged ${dupRef} “${dup.t.title}” into this task` },
      { taskId: duplicateId, authorId: actorId, body: `Merged into ${keepRef}` },
    ]);
  });
  await syncTaskTodos([duplicateId, keepId]);
  return { ref: keepRef };
}
