import "server-only";
import { and, eq, max, sql } from "drizzle-orm";
import { db, projects, tasks } from "@/db";
import type { Priority, TaskStatus } from "@/db/schema";
import { syncTaskTodos } from "./sprint-todos";
import { notifyAssigned } from "./task-notify";

/** Creates a task with the next per-project number. Shared by the UI and the MCP connector. */
export async function insertTask(input: {
  projectId: string;
  title: string;
  creatorId: string;
  description?: string;
  status?: TaskStatus;
  priority?: Priority;
  assigneeId?: string | null;
  dueDate?: string | null;
  leadId?: string | null;
  properties?: Record<string, string>;
  sprintId?: string | null;
  releaseId?: string | null;
  stage?: string;
}) {
  const status = input.status ?? "todo";
  const created = await db.transaction(async (tx) => {
    const [proj] = await tx
      .update(projects)
      .set({ taskCounter: sql`${projects.taskCounter} + 1` })
      .where(eq(projects.id, input.projectId))
      .returning({ n: projects.taskCounter, key: projects.key, defaultAssigneeId: projects.defaultAssigneeId });
    if (!proj) throw new Error("Project not found");
    const [pos] = await tx
      .select({ p: max(tasks.position) })
      .from(tasks)
      .where(and(eq(tasks.projectId, input.projectId), eq(tasks.status, status)));
    const [task] = await tx
      .insert(tasks)
      .values({
        projectId: input.projectId,
        number: proj.n,
        title: input.title,
        description: input.description ?? "",
        status,
        priority: input.priority ?? "none",
        // no owner picked: the project's default owner, if it has one
        assigneeId: input.assigneeId === undefined ? proj.defaultAssigneeId : input.assigneeId,
        dueDate: input.dueDate ?? null,
        leadId: input.leadId ?? null,
        properties: input.properties ?? {},
        sprintId: input.sprintId ?? null,
        releaseId: input.releaseId ?? null,
        stage: input.stage ?? "",
        creatorId: input.creatorId,
        position: (pos?.p ?? 0) + 1000,
        completedAt: status === "done" ? new Date() : null,
      })
      .returning();
    return { ...task, ref: `${proj.key}-${proj.n}` };
  });
  if (created.assigneeId && created.assigneeId !== input.creatorId) await notifyAssigned([created.id], input.creatorId, "assigned");
  return created;
}

export type TaskPatch = Partial<{
  title: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string | null;
  dueDate: string | null;
  linkedDocId: string | null;
  description: string;
  // extra project fields to set; an empty value clears that field
  properties: Record<string, string>;
  releaseId: string | null;
  stage: string;
}>;

/** actorId: who made the change, so a new owner hears about it (and the actor doesn't). */
export async function patchTask(id: string, patch: TaskPatch, actorId?: string) {
  const [before] = patch.assigneeId !== undefined ? await db.select({ a: tasks.assigneeId }).from(tasks).where(eq(tasks.id, id)) : [];
  const { properties, ...rest } = patch;
  const set: Record<string, unknown> = { ...rest };
  if (properties && Object.keys(properties).length) {
    const add = Object.fromEntries(Object.entries(properties).filter(([, v]) => v));
    const drop = Object.keys(properties).filter((k) => !properties[k]);
    set.properties = sql`(${tasks.properties} || ${JSON.stringify(add)}::jsonb) - ${drop}::text[]`;
  }
  if (patch.status) set.completedAt = patch.status === "done" ? new Date() : null;
  const [t] = await db.update(tasks).set(set).where(eq(tasks.id, id)).returning();
  await syncTaskTodos([id]);
  if (actorId && patch.assigneeId && patch.assigneeId !== before?.a) await notifyAssigned([id], actorId, "assigned");
  return t;
}

/**
 * Checks extra field values against the project: the field must be one of its fields, and when
 * the field has fixed choices (e.g. Category) the value must be one of them (any case).
 * Returns the values with field names and choices spelled as the project has them.
 */
export async function checkFieldValues(projectId: string, values: Record<string, string>) {
  const [p] = await db.select({ fields: projects.fields, options: projects.fieldOptions }).from(projects).where(eq(projects.id, projectId));
  if (!p) return { error: "Project not found." };
  const out: Record<string, string> = {};
  for (const [rawField, rawValue] of Object.entries(values)) {
    const field = p.fields.find((f) => f.toLowerCase() === rawField.trim().toLowerCase());
    if (!field) return { error: `"${rawField}" isn't a field of this project. Its fields: ${p.fields.join(", ") || "none"}.` };
    const value = rawValue.trim();
    const choices = p.options[field];
    if (value && choices?.length) {
      const match = choices.find((c) => c.toLowerCase() === value.toLowerCase());
      if (!match) return { error: `"${value}" isn't a choice for ${field}. Choices: ${choices.join(", ")}.` };
      out[field] = match;
    } else out[field] = value;
  }
  return { values: out };
}
