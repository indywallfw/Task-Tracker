import "server-only";
import { and, asc, eq, ilike, isNull, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, projects, releases, tasks, users } from "@/db";

export type TaskCard = {
  id: string;
  number: number;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  position: number;
  assigneeId: string | null;
  assigneeName: string | null;
  projectId: string;
  projectKey: string;
  projectName: string;
  properties: Record<string, string>;
  releaseId: string | null;
  version: string | null;
  stage: string;
  aliases: string[];
  waitingOnId: string | null;
  waitingOnName: string | null;
  waitingFor: string;
  waitingSince: Date | null;
  parentId: string | null;
  // sub-tasks: all, and still open
  subtaskCount: number;
  subtaskOpen: number;
  // tasks it depends on that aren't finished yet
  blockingCount: number;
  blockedReason: string;
  staleReason: string;
  estimateHours: number | null;
  startDate: string | null;
};

const assignee = alias(users, "assignee");
const waitingOn = alias(users, "waiting_on");

export async function queryTasks(where: SQL[]): Promise<TaskCard[]> {
  return db
    .select({
      id: tasks.id,
      number: tasks.number,
      title: tasks.title,
      status: tasks.status,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      position: tasks.position,
      assigneeId: tasks.assigneeId,
      assigneeName: assignee.name,
      projectId: tasks.projectId,
      projectKey: projects.key,
      projectName: projects.name,
      properties: tasks.properties,
      releaseId: tasks.releaseId,
      version: releases.version,
      stage: tasks.stage,
      aliases: tasks.aliases,
      waitingOnId: tasks.waitingOnId,
      waitingOnName: waitingOn.name,
      waitingFor: tasks.waitingFor,
      waitingSince: tasks.waitingSince,
      parentId: tasks.parentId,
      subtaskCount: sql<number>`(select count(*)::int from tasks st where st.parent_id = ${tasks.id})`,
      subtaskOpen: sql<number>`(select count(*)::int from tasks st where st.parent_id = ${tasks.id} and st.status not in ('done', 'stale'))`,
      blockingCount: sql<number>`(select count(*)::int from task_dependencies td join tasks bt on bt.id = td.depends_on_id where td.task_id = ${tasks.id} and bt.status not in ('done', 'stale'))`,
      blockedReason: tasks.blockedReason,
      staleReason: tasks.staleReason,
      estimateHours: tasks.estimateHours,
      startDate: tasks.startDate,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(assignee, eq(assignee.id, tasks.assigneeId))
    .leftJoin(releases, eq(releases.id, tasks.releaseId))
    .leftJoin(waitingOn, eq(waitingOn.id, tasks.waitingOnId))
    .where(and(...where))
    .orderBy(asc(tasks.position), asc(tasks.createdAt));
}

export function assigneeFilter(value: string | undefined, meId: string): SQL | undefined {
  if (!value) return undefined;
  if (value === "me") return eq(tasks.assigneeId, meId);
  if (value === "none") return isNull(tasks.assigneeId);
  return eq(tasks.assigneeId, value);
}

export function titleFilter(q: string | undefined): SQL | undefined {
  return q ? ilike(tasks.title, `%${q.replace(/[%_]/g, "\\$&")}%`) : undefined;
}

/** Only top-level tasks (sub-tasks show under their parent). */
export const topLevel = () => isNull(tasks.parentId);
