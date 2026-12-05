import "server-only";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { comments, db, homeVisits, leads, products, projects, releases, tasks, todos, users } from "@/db";
import { OPEN_LEAD_STAGES, todayISO } from "./constants";
import { queryTasks, type TaskCard } from "./tasks-query";
import { getCalendarItems, type CalItem } from "./calendar";
import { productsOf } from "./automations";
import { addDays, fromISO } from "./recurrence";
import { openTask } from "@/lib/task-graph";

/**
 * Data for the My work overview: it goes from the big picture (launch and team pulse) to what
 * to do right now. Times are the server's zone, like todayISO().
 */

const HOUR = 3600000;

/** Monday of the week a date is in. */
export function weekStart(iso: string) {
  const dow = fromISO(iso).getDay(); // 0 = Sunday
  return addDays(iso, -((dow + 6) % 7));
}

/**
 * Records this visit. A visit starts after 30 minutes away; "since" is when the visit before
 * started, so reloading the page doesn't empty "Needs you". Never more than 7 days back.
 */
export async function recordVisit(userId: string) {
  const now = new Date();
  const [v] = await db.select().from(homeVisits).where(eq(homeVisits.userId, userId));
  let since: Date;
  if (!v) {
    await db.insert(homeVisits).values({ userId, lastAt: now }).onConflictDoNothing();
    since = new Date(now.getTime() - 24 * HOUR);
  } else if (now.getTime() - v.lastAt.getTime() > 0.5 * HOUR) {
    await db.update(homeVisits).set({ prevAt: v.lastAt, lastAt: now }).where(eq(homeVisits.userId, userId));
    since = v.lastAt;
  } else {
    await db.update(homeVisits).set({ lastAt: now }).where(eq(homeVisits.userId, userId));
    since = v.prevAt ?? new Date(now.getTime() - 24 * HOUR);
  }
  const floor = new Date(now.getTime() - 7 * 24 * HOUR);
  return { since: since < floor ? floor : since, weekDismissed: v?.weekDismissed ?? null };
}

export type PulseItem = { productId: string; product: string; version: string; percent: number; blocked: number; overdue: number };

/** Active launch/update pipelines of the person's products (every product if they're on none), and the team's state. */
export async function getPulse(userId: string, today: string) {
  const mine = await productsOf(userId);
  const active = await db
    .select({ id: releases.id, productId: releases.productId, version: releases.version, product: products.name })
    .from(releases)
    .innerJoin(products, eq(products.id, releases.productId))
    .where(and(eq(releases.status, "active"), eq(products.archived, false), mine.length ? inArray(releases.productId, mine) : undefined))
    .orderBy(products.name);
  const ids = active.map((r) => r.id);
  const counts = ids.length
    ? await db
        .select({
          id: tasks.releaseId,
          total: sql<number>`count(*)::int`,
          done: sql<number>`count(*) filter (where ${tasks.status} = 'done')::int`,
          blocked: sql<number>`count(*) filter (where ${tasks.status} <> 'done' and ${tasks.waitingOnId} is not null)::int`,
          overdue: sql<number>`count(*) filter (where ${tasks.status} <> 'done' and ${tasks.dueDate} < ${today})::int`,
        })
        .from(tasks)
        .where(inArray(tasks.releaseId, ids))
        .groupBy(tasks.releaseId)
    : [];
  const byId = new Map(counts.map((c) => [c.id, c]));
  const items: PulseItem[] = active.map((r) => {
    const c = byId.get(r.id);
    return {
      productId: r.productId,
      product: r.product,
      version: r.version,
      percent: c?.total ? Math.round((c.done / c.total) * 100) : 0,
      blocked: c?.blocked ?? 0,
      overdue: c?.overdue ?? 0,
    };
  });
  // the team: everyone's open work in those products (or everywhere)
  const productIds = [...new Set(active.map((r) => r.productId))];
  const [team] = await db
    .select({
      inProgress: sql<number>`count(*) filter (where ${tasks.status} = 'in_progress')::int`,
      blocked: sql<number>`count(*) filter (where ${tasks.waitingOnId} is not null)::int`,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(openTask(), productIds.length ? inArray(projects.productId, productIds) : undefined));
  return { items, inProgress: team?.inProgress ?? 0, blocked: team?.blocked ?? 0 };
}

/** Tasks other people are blocked on until this person does something, longest wait first. */
export async function getWaitingOnMe(userId: string) {
  const rows = await queryTasks([eq(tasks.waitingOnId, userId), openTask()]);
  return rows.sort((a, b) => (a.waitingSince?.getTime() ?? 0) - (b.waitingSince?.getTime() ?? 0));
}

export type NextItem = {
  kind: "task" | "todo";
  id: string;
  title: string;
  ref?: string;
  href: string;
  context: string;
  status?: string;
  /** e.g. "holds G2 for 1.0.20" */
  gate?: string;
};

const PRIORITY_SCORE: Record<string, number> = { urgent: 30, high: 20, medium: 10, low: 0, none: 0 };

/**
 * What to work on next: the person's open tasks that aren't blocked, and to-dos due by today
 * without a time (timed ones are on the timeline). In-progress work, overdue and due-today,
 * priority, and tasks holding their pipeline's current gate rank first.
 */
export async function getNextUp(userId: string, mine: TaskCard[], today: string): Promise<NextItem[]> {
  const releaseIds = [...new Set(mine.map((t) => t.releaseId).filter((r): r is string => !!r))];
  const rels = releaseIds.length
    ? await db.select({ id: releases.id, status: releases.status, stages: releases.stages, passed: releases.passedStages }).from(releases).where(inArray(releases.id, releaseIds))
    : [];
  const currentStage = new Map(rels.filter((r) => r.status === "active").map((r) => [r.id, r.stages.find((s) => !r.passed.includes(s)) ?? ""]));

  const scored: { item: NextItem; score: number }[] = [];
  for (const t of mine) {
    if (t.waitingOnId) continue;
    const gate = t.releaseId && t.stage && currentStage.get(t.releaseId) === t.stage ? `holds ${t.stage} for ${t.version}` : undefined;
    let score = PRIORITY_SCORE[t.priority] ?? 0;
    if (t.status === "in_progress") score += 50;
    else if (t.status === "in_review") score -= 20;
    if (t.dueDate && t.dueDate < today) score += 40;
    else if (t.dueDate === today) score += 30;
    else if (t.dueDate && t.dueDate <= addDays(today, 3)) score += 10;
    if (gate) score += 25;
    else if (t.releaseId && currentStage.has(t.releaseId)) score += 10;
    scored.push({
      score,
      item: {
        kind: "task",
        id: t.id,
        title: t.title,
        ref: `${t.projectKey}-${t.number}`,
        href: `/tasks/${t.id}`,
        context: [t.version ? `${t.projectName} · ${t.version}` : t.projectName, dueText(t.dueDate, today)].filter(Boolean).join(" · "),
        status: t.status,
        gate,
      },
    });
  }
  const dueTodos = await db
    .select({ id: todos.id, title: todos.title, dueDate: todos.dueDate, priority: todos.priority, listId: todos.listId })
    .from(todos)
    .where(and(eq(todos.userId, userId), isNull(todos.completedAt), isNull(todos.parentId), isNull(todos.taskId), isNull(todos.dueTime), lte(todos.dueDate, today)));
  for (const t of dueTodos) {
    const score = (t.dueDate! < today ? 40 : 30) + ([0, 20, 10, 5, 0][t.priority] ?? 0);
    scored.push({
      score,
      item: { kind: "todo", id: t.id, title: t.title, href: t.listId ? `/todos/list/${t.listId}` : "/todos/today", context: `To-do · ${dueText(t.dueDate, today)}` },
    });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.item);
}

function dueText(date: string | null, today: string) {
  if (!date) return "";
  if (date === today) return "due today";
  if (date < today) {
    const days = Math.round((fromISO(today).getTime() - fromISO(date).getTime()) / 86400000);
    return `${days} day${days === 1 ? "" : "s"} overdue`;
  }
  if (date === addDays(today, 1)) return "due tomorrow";
  return `due ${fromISO(date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

export async function getToday(userId: string, today: string) {
  const { items } = await getCalendarItems(userId, today, today, "/calendar?");
  // events and timed to-dos on the timeline; tasks due today show in Next up instead
  const timed = items.filter((i) => i.start && i.source !== "task" && !i.done).sort((a, b) => a.start!.localeCompare(b.start!));
  const allDay = items.filter((i) => !i.start && (i.source === "event" || i.source === "google"));
  return { timed, allDay };
}

/** Minutes until the next timed item starts, or null when nothing else is on today. */
export function freeMinutes(timed: CalItem[], now: Date) {
  const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const current = timed.find((i) => i.start! <= hm && (i.end ?? i.start!) > hm);
  if (current) return { busyUntil: current.end ?? current.start!, minutes: 0 };
  const next = timed.find((i) => i.start! > hm);
  if (!next) return null;
  const [h, m] = next.start!.split(":").map(Number);
  return { minutes: h * 60 + m - (now.getHours() * 60 + now.getMinutes()), nextTitle: next.title, nextAt: next.start! };
}

/** What this person finished today, and what's still due by today (for the evening wrap-up). */
export async function getWrapUp(userId: string, mine: TaskCard[], today: string) {
  const start = new Date(`${today}T00:00:00`);
  const [doneTasks, doneTodos, leftTodos] = await Promise.all([
    db
      .select({ id: tasks.id, title: tasks.title })
      .from(tasks)
      .where(and(eq(tasks.assigneeId, userId), eq(tasks.status, "done"), gte(tasks.completedAt, start))),
    db
      .select({ id: todos.id, title: todos.title })
      .from(todos)
      .where(and(eq(todos.userId, userId), isNull(todos.parentId), isNull(todos.taskId), gte(todos.completedAt, start))),
    db
      .select({ id: todos.id })
      .from(todos)
      .where(and(eq(todos.userId, userId), isNull(todos.completedAt), isNull(todos.parentId), isNull(todos.taskId), lte(todos.dueDate, today))),
  ]);
  const leftTasks = mine.filter((t) => t.dueDate && t.dueDate <= today);
  return { done: [...doneTasks, ...doneTodos], left: leftTasks.length + leftTodos.length };
}

export type NeedsItem = { key: string; kind: "comment" | "assigned" | "follow-up" | "stale"; title: string; detail: string; href: string; at?: Date };

/** What changed for this person since their last visit, plus follow-ups due and work gone quiet. */
export async function getNeedsYou(userId: string, since: Date, today: string): Promise<NeedsItem[]> {
  const author = users;
  const [newComments, assigned, followUps, stale] = await Promise.all([
    db
      .select({ id: comments.id, body: comments.body, at: comments.createdAt, taskId: tasks.id, number: tasks.number, key: projects.key, who: author.name })
      .from(comments)
      .innerJoin(tasks, eq(tasks.id, comments.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(author, eq(author.id, comments.authorId))
      .where(
        and(
          gte(comments.createdAt, since),
          or(isNull(comments.authorId), ne(comments.authorId, userId)),
          or(eq(tasks.assigneeId, userId), eq(tasks.creatorId, userId)),
        ),
      )
      .orderBy(desc(comments.createdAt))
      .limit(15),
    db
      .select({ id: tasks.id, title: tasks.title, number: tasks.number, key: projects.key, at: tasks.createdAt, who: users.name })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(users, eq(users.id, tasks.creatorId))
      .where(and(eq(tasks.assigneeId, userId), openTask(), gte(tasks.createdAt, since), or(isNull(tasks.creatorId), ne(tasks.creatorId, userId))))
      .orderBy(desc(tasks.createdAt))
      .limit(10),
    db
      .select({ id: leads.id, company: leads.company, next: leads.nextFollowUp })
      .from(leads)
      .where(and(eq(leads.ownerId, userId), inArray(leads.stage, OPEN_LEAD_STAGES as never[]), isNotNull(leads.nextFollowUp), lte(leads.nextFollowUp, today)))
      .limit(10),
    db
      .select({ id: tasks.id, title: tasks.title, number: tasks.number, key: projects.key, at: tasks.updatedAt })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(eq(tasks.assigneeId, userId), eq(tasks.status, "in_progress"), lt(tasks.updatedAt, new Date(Date.now() - 7 * 24 * HOUR))))
      .limit(5),
  ]);
  const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const items: NeedsItem[] = [
    ...newComments.map((c) => {
      const text = plain(c.body);
      return {
        key: `c:${c.id}`,
        kind: "comment" as const,
        title: `${c.who ?? (text.startsWith("GitHub:") ? "GitHub" : "Someone")} on ${c.key}-${c.number}`,
        detail: text.length > 90 ? `${text.slice(0, 87)}…` : text,
        href: `/tasks/${c.taskId}`,
        at: c.at,
      };
    }),
    ...assigned.map((t) => ({
      key: `a:${t.id}`,
      kind: "assigned" as const,
      title: `${t.who ?? "Someone"} gave you ${t.key}-${t.number}`,
      detail: t.title,
      href: `/tasks/${t.id}`,
      at: t.at,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const l of followUps) {
    items.push({ key: `l:${l.id}`, kind: "follow-up", title: `Follow up with ${l.company}`, detail: l.next! < today ? `was due ${l.next}` : "due today", href: `/leads/${l.id}` });
  }
  for (const t of stale) {
    items.push({ key: `s:${t.id}`, kind: "stale", title: `${t.key}-${t.number} has been quiet for a week`, detail: t.title, href: `/tasks/${t.id}` });
  }
  return items;
}

export type WeekItem = { kind: "task" | "todo"; id: string; title: string; ref?: string; href: string; due: string | null; started: boolean };

/**
 * The rest of this week (through Sunday; from Saturday on, through next Sunday): work not started
 * yet and work in progress that's due by then, overdue included, plus to-dos due after today.
 * Not-started tasks with no date are only counted.
 */
export async function getWeekAhead(userId: string, mine: TaskCard[], today: string) {
  const dow = fromISO(today).getDay();
  const end = addDays(weekStart(today), dow === 6 || dow === 0 ? 13 : 6);
  const items: WeekItem[] = [];
  let undated = 0;
  for (const t of mine) {
    const started = t.status === "in_progress" || t.status === "in_review";
    if (!t.dueDate) {
      if (!started) undated++;
      continue;
    }
    if (t.dueDate > end) continue;
    items.push({ kind: "task", id: t.id, title: t.title, ref: `${t.projectKey}-${t.number}`, href: `/tasks/${t.id}`, due: t.dueDate, started });
  }
  const weekTodos = await db
    .select({ id: todos.id, title: todos.title, dueDate: todos.dueDate, listId: todos.listId })
    .from(todos)
    .where(and(eq(todos.userId, userId), isNull(todos.completedAt), isNull(todos.parentId), isNull(todos.taskId), gte(todos.dueDate, addDays(today, 1)), lte(todos.dueDate, end)));
  for (const t of weekTodos) {
    items.push({ kind: "todo", id: t.id, title: t.title, href: t.listId ? `/todos/list/${t.listId}` : "/todos/upcoming", due: t.dueDate, started: false });
  }
  items.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
  // a count per day from today to the end, overdue folded into today
  const days: { iso: string; n: number }[] = [];
  for (let d = today; d <= end; d = addDays(d, 1)) days.push({ iso: d, n: 0 });
  for (const i of items) {
    const day = days.find((d) => d.iso === (i.due! < today ? today : i.due));
    if (day) day.n++;
  }
  return { end, items, undated, days };
}

/** Last week, for the Monday card: what the team finished and shipped. */
export async function getLastWeek(userId: string, monday: string) {
  const from = new Date(`${addDays(monday, -7)}T00:00:00`);
  const to = new Date(`${monday}T00:00:00`);
  const [byPerson, launched] = await Promise.all([
    db
      .select({ id: tasks.assigneeId, name: users.name, n: sql<number>`count(*)::int` })
      .from(tasks)
      .leftJoin(users, eq(users.id, tasks.assigneeId))
      .where(and(eq(tasks.status, "done"), gte(tasks.completedAt, from), lt(tasks.completedAt, to)))
      .groupBy(tasks.assigneeId, users.name)
      .orderBy(desc(sql`count(*)`)),
    db
      .select({ version: releases.version, product: products.name, notesDocId: releases.notesDocId })
      .from(releases)
      .innerJoin(products, eq(products.id, releases.productId))
      .where(and(gte(releases.launchedAt, from), lt(releases.launchedAt, to))),
  ]);
  const total = byPerson.reduce((s, p) => s + p.n, 0);
  const mineDone = byPerson.find((p) => p.id === userId)?.n ?? 0;
  const top = byPerson.filter((p) => p.name).slice(0, 3).map((p) => ({ name: p.name!, n: p.n }));
  return { total, mine: mineDone, top, launched };
}

export { todayISO };
