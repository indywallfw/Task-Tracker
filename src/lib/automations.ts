import "server-only";
import { and, asc, eq, isNotNull, lt, sql } from "drizzle-orm";
import { db, productMembers, projects, sprints, tasks } from "@/db";
import { todayISO } from "./constants";
import { claimOnce, notifyUsers } from "./push";
import { syncSprintTodos } from "./sprint-todos";
import { openTask } from "@/lib/task-graph";

/**
 * Housekeeping run by the every-minute cron (each job is cheap when there's nothing to do):
 * - sprint roll-over: a sprint past its end date is completed, the next one starts (created
 *   if needed, same length), and unfinished tasks move into it
 * - stale-work nudge: on Monday mornings, people hear about their tasks that have sat in
 *   progress for two weeks without a change or comment
 */
export async function runAutomations(now = new Date()) {
  const rolled = await rollOverSprints();
  const nudged = now.getDay() === 1 && now.getHours() >= 10 && now.getHours() < 13 ? await nudgeStaleWork() : 0;
  return { rolled, nudged };
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

/** "Sprint 3" -> "Sprint 4"; anything else gets " (next)". */
const nextName = (name: string) => {
  const m = name.match(/^(.*?)(\d+)(\D*)$/);
  return m ? `${m[1]}${Number(m[2]) + 1}${m[3]}` : `${name} (next)`;
};

export async function rollOverSprints() {
  const today = todayISO();
  const due = await db
    .select()
    .from(sprints)
    .where(and(eq(sprints.status, "active"), isNotNull(sprints.endDate), lt(sprints.endDate, today)));
  for (const s of due) {
    let [next] = await db
      .select()
      .from(sprints)
      .where(and(eq(sprints.productId, s.productId), eq(sprints.status, "planned")))
      .orderBy(asc(sprints.startDate), asc(sprints.createdAt))
      .limit(1);
    if (!next) {
      // same length as the one ending, starting the Monday after it
      const end = s.endDate!;
      const length = s.startDate ? Math.round((Date.parse(end) - Date.parse(s.startDate)) / 86400000) : 4;
      let start = addDays(end, 1);
      while (new Date(`${start}T12:00:00`).getDay() !== 1) start = addDays(start, 1);
      if (start < today) start = today;
      [next] = await db
        .insert(sprints)
        .values({ productId: s.productId, name: nextName(s.name), goal: "", startDate: start, endDate: addDays(start, length), status: "planned" })
        .returning();
    }
    const moved = await db
      .update(tasks)
      .set({ sprintId: next.id })
      .where(and(eq(tasks.sprintId, s.id), openTask()))
      .returning({ id: tasks.id });
    await db.update(sprints).set({ status: "completed" }).where(eq(sprints.id, s.id));
    await db.update(sprints).set({ status: "active" }).where(eq(sprints.id, next.id));
    await syncSprintTodos(s.id);
    await syncSprintTodos(next.id);
    const people = await db.select({ id: productMembers.userId }).from(productMembers).where(eq(productMembers.productId, s.productId));
    await notifyUsers(
      people.map((p) => p.id),
      "assigned",
      {
        title: `${s.name} finished, ${next.name} started`,
        body: moved.length ? `${moved.length} unfinished task${moved.length === 1 ? "" : "s"} moved to ${next.name}.` : "Everything was done.",
        url: `/products/${s.productId}?tab=sprints`,
        tag: `sprint-${s.id}`,
      },
    );
  }
  return due.length;
}

export async function nudgeStaleWork() {
  const today = todayISO();
  if (!(await claimOnce(`stale:${today}`))) return 0;
  // in progress, no change to the task and no comment for 14 days
  const stale = await db
    .select({ id: tasks.id, number: tasks.number, key: projects.key, assigneeId: tasks.assigneeId })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(tasks.status, "in_progress"),
        isNotNull(tasks.assigneeId),
        sql`${tasks.updatedAt} < now() - interval '14 days'`,
        sql`not exists (select 1 from comments c where c.task_id = ${tasks.id} and c.created_at > now() - interval '14 days')`,
      ),
    );
  const byPerson = new Map<string, typeof stale>();
  stale.forEach((t) => byPerson.set(t.assigneeId!, [...(byPerson.get(t.assigneeId!) ?? []), t]));
  let sent = 0;
  for (const [userId, list] of byPerson) {
    const refs = list.slice(0, 5).map((t) => `${t.key}-${t.number}`).join(", ");
    sent += await notifyUsers([userId], "reminders", {
      title: `${list.length} task${list.length === 1 ? " hasn't" : "s haven't"} moved in two weeks`,
      body: `${refs}${list.length > 5 ? "…" : ""}. Update them, or move them back if they're paused.`,
      url: list.length === 1 ? `/tasks/${list[0].id}` : "/?assignee=me",
      tag: "stale-work",
    });
  }
  return sent;
}

/** Products a person is on, for their morning summary. */
export async function productsOf(userId: string) {
  const rows = await db.select({ id: productMembers.productId }).from(productMembers).where(eq(productMembers.userId, userId));
  return rows.map((r) => r.id);
}

