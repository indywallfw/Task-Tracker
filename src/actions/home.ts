"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { db, homeVisits, tasks, todos } from "@/db";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/constants";
import { patchTask } from "@/lib/task-service";
import { checkStatusChange, openTask } from "@/lib/task-graph";
import { weekStart } from "@/lib/my-work";

const id = z.string().uuid();

function refresh() {
  revalidatePath("/");
  revalidatePath("/todos", "layout");
}

/** Next up's buttons: start, finish or push to tomorrow a task or to-do. */
export async function nextUpAction(formData: FormData) {
  const user = await requireUser();
  const itemId = id.parse(formData.get("id"));
  const kind = formData.get("kind") === "todo" ? "todo" : "task";
  const what = z.enum(["start", "done", "tomorrow"]).parse(formData.get("do"));
  if (kind === "task") {
    if (what === "start") await patchTask(itemId, { status: "in_progress" }, user.id);
    else if (what === "done") {
      // a task with open sub-tasks can't be completed yet: show why on its page
      const err = await checkStatusChange(itemId, "done");
      if (err) redirect(`/tasks/${itemId}?notice=${encodeURIComponent(err)}`);
      await patchTask(itemId, { status: "done" }, user.id);
    }
    else await patchTask(itemId, { dueDate: todayISO(1) }, user.id);
    revalidatePath(`/tasks/${itemId}`);
  } else {
    const own = and(eq(todos.id, itemId), eq(todos.userId, user.id));
    if (what === "done") await db.update(todos).set({ completedAt: new Date() }).where(own);
    else if (what === "tomorrow") await db.update(todos).set({ dueDate: todayISO(1) }).where(own);
  }
  refresh();
}

/** The evening wrap-up: everything of yours still due by today moves to tomorrow. */
export async function carryOverToTomorrow() {
  const user = await requireUser();
  const today = todayISO();
  await db
    .update(todos)
    .set({ dueDate: todayISO(1) })
    .where(and(eq(todos.userId, user.id), isNull(todos.completedAt), isNull(todos.parentId), isNull(todos.taskId), lte(todos.dueDate, today)));
  const due = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.assigneeId, user.id), openTask(), lte(tasks.dueDate, today)));
  for (const t of due) await patchTask(t.id, { dueDate: todayISO(1) }, user.id);
  refresh();
}

export async function dismissWeekCard() {
  const user = await requireUser();
  await db
    .insert(homeVisits)
    .values({ userId: user.id, weekDismissed: weekStart(todayISO()) })
    .onConflictDoUpdate({ target: homeVisits.userId, set: { weekDismissed: weekStart(todayISO()) } });
  revalidatePath("/");
}
