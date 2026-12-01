import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { comments, db, docs, leads, projects, sprints, tasks, users } from "@/db";
import { requireUser } from "@/lib/auth";
import { getActiveUsers } from "@/lib/data";
import { PRIORITIES, STATUSES } from "@/lib/constants";
import { addComment, deleteComment, deleteTask, setTaskWaiting, updateTask } from "@/actions/tasks";
import { updateTaskProperty } from "@/actions/task-properties";
import { setTaskRelease, setTaskStage } from "@/actions/releases";
import { releaseOptions } from "@/components/pipeline-tab";
import { setTaskSprint } from "@/actions/products";
import { ActionForm } from "@/components/action-form";
import { AutoSubmitInput, AutoSubmitSelect, SubmitOnBlurTextarea } from "@/components/auto-submit";
import { Avatar } from "@/components/avatar";
import { ConfirmButton } from "@/components/confirm-button";
import { TaskDescription } from "@/components/task-description";
import { waitingAge } from "@/components/waiting-chip";

const creator = alias(users, "creator");

const isId = (v: string) => z.string().uuid().safeParse(v).success;

export async function generateMetadata({ params }: PageProps<"/tasks/[id]">) {
  const { id } = await params;
  if (!isId(id)) return {};
  const [t] = await db.select({ title: tasks.title }).from(tasks).where(eq(tasks.id, id));
  return { title: t?.title ?? "Task" };
}

export default async function TaskPage({ params }: PageProps<"/tasks/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const [row] = await db
    .select({ task: tasks, project: projects, creatorName: creator.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(creator, eq(creator.id, tasks.creatorId))
    .where(eq(tasks.id, id));
  if (!row) notFound();
  const { task, project } = row;

  const [people, thread, docList] = await Promise.all([
    getActiveUsers(),
    db
      .select({ id: comments.id, body: comments.body, createdAt: comments.createdAt, authorId: comments.authorId, author: users.name })
      .from(comments)
      .leftJoin(users, eq(users.id, comments.authorId))
      .where(eq(comments.taskId, id))
      .orderBy(asc(comments.createdAt)),
    db.select({ id: docs.id, title: docs.title }).from(docs).orderBy(asc(docs.title)),
  ]);
  // sprints of the project's product that aren't finished, plus the task's own sprint
  const sprintList = project.productId
    ? (
        await db
          .select({ id: sprints.id, name: sprints.name, status: sprints.status })
          .from(sprints)
          .where(eq(sprints.productId, project.productId))
          .orderBy(asc(sprints.createdAt))
      ).filter((s) => s.status !== "completed" || s.id === task.sprintId)
    : [];
  const [lead] = task.leadId
    ? await db.select({ id: leads.id, company: leads.company }).from(leads).where(eq(leads.id, task.leadId))
    : [];
  const linkedDoc = docList.find((d) => d.id === task.linkedDocId);
  const versions = await releaseOptions(project.productId);
  const taskRelease = versions.find((r) => r.id === task.releaseId);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-5 md:px-8 md:py-8 lg:flex-row lg:gap-10">
      <div className="min-w-0 flex-1">
        <nav className="mb-3 text-sm text-stone-500">
          <Link href={`/projects/${project.id}`} className="hover:underline">
            {project.name}
          </Link>{" "}
          / <span className="font-mono">{project.key}-{task.number}</span>
          {task.aliases.length > 0 && <span className="ml-2 text-xs">(formerly {task.aliases.join(", ")})</span>}
          {lead && (
            <>
              {" · for lead "}
              <Link href={`/leads/${lead.id}`} className="text-blue-700 hover:underline">
                {lead.company}
              </Link>
            </>
          )}
        </nav>

        <form action={updateTask} key={task.title}>
          <input type="hidden" name="id" value={task.id} />
          <input
            name="title"
            defaultValue={task.title}
            className="w-full bg-transparent text-2xl font-semibold tracking-tight outline-none"
            aria-label="Title"
          />
          <p className="mt-1 text-xs text-stone-400">Press Enter to save the title.</p>
        </form>

        <div className="mt-6">
          <TaskDescription id={task.id} html={task.description} />
        </div>

        <section className="mt-10">
          <h2 className="mb-3 text-sm font-medium text-stone-700">Comments</h2>
          <div className="space-y-4">
            {thread.map((c) => (
              <div key={c.id} className="flex gap-3">
                <Avatar name={c.author ?? (c.body.startsWith("GitHub:") ? "GitHub" : "?")} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-stone-500">
                    <span className="font-medium text-stone-700">{c.author ?? (c.body.startsWith("GitHub:") ? "GitHub" : "Former user")}</span>
                    {c.createdAt.toLocaleString()}
                    {(c.authorId === user.id || user.role === "admin") && (
                      <form action={deleteComment} className="ml-auto">
                        <input type="hidden" name="id" value={c.id} />
                        <button className="text-stone-400 hover:text-red-700">Delete</button>
                      </form>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-sm">{c.body}</p>
                </div>
              </div>
            ))}
            {thread.length === 0 && <p className="text-sm text-stone-400">No comments yet.</p>}
          </div>
          <ActionForm action={addComment} submitLabel="Comment" className="mt-4 space-y-2" resetOnSuccess>
            <input type="hidden" name="taskId" value={task.id} />
            <textarea className="input" name="body" rows={3} placeholder="Write a comment…" required />
          </ActionForm>
        </section>
      </div>

      {/* keyed on updatedAt so the fields remount with fresh values after each save */}
      <aside key={task.updatedAt.getTime()} className="w-full space-y-5 border-t border-stone-200 pt-6 lg:w-64 lg:shrink-0 lg:border-0 lg:pt-8">
        <Property label="Status">
          <form action={updateTask}>
            <input type="hidden" name="id" value={task.id} />
            <AutoSubmitSelect className="input py-1.5" name="status" defaultValue={task.status}>
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </AutoSubmitSelect>
          </form>
        </Property>
        <Property label="Assignee">
          <form action={updateTask}>
            <input type="hidden" name="id" value={task.id} />
            <AutoSubmitSelect className="input py-1.5" name="assigneeId" defaultValue={task.assigneeId ?? ""}>
              <option value="">Unassigned</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </AutoSubmitSelect>
          </form>
        </Property>
        <Property label="Waiting on">
          {task.waitingOnId && task.status !== "done" && (
            <p className="mb-1.5 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800 ring-1 ring-amber-200">
              Blocked on {people.find((p) => p.id === task.waitingOnId)?.name ?? "a former teammate"}
              {task.waitingFor && <>: {task.waitingFor}</>}
              {task.waitingSince && <span className="text-amber-600"> · {waitingAge(task.waitingSince)}</span>}
            </p>
          )}
          <form action={setTaskWaiting} className="space-y-1.5">
            <input type="hidden" name="taskId" value={task.id} />
            <select className="input py-1.5" name="waitingOnId" defaultValue={task.waitingOnId ?? ""} aria-label="Waiting on">
              <option value="">Nobody</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <input
                className="input min-w-0 flex-1 py-1 text-sm"
                name="waitingFor"
                defaultValue={task.waitingFor}
                placeholder="For what, e.g. API keys"
                aria-label="Waiting for"
                maxLength={200}
              />
              <button className="btn-secondary py-1 text-sm">Set</button>
            </div>
          </form>
        </Property>
        <Property label="Priority">
          <form action={updateTask}>
            <input type="hidden" name="id" value={task.id} />
            <AutoSubmitSelect className="input py-1.5" name="priority" defaultValue={task.priority}>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </AutoSubmitSelect>
          </form>
        </Property>
        {project.productId && (
          <Property label="Sprint">
            <form action={setTaskSprint}>
              <input type="hidden" name="taskId" value={task.id} />
              <AutoSubmitSelect className="input py-1.5" name="sprintId" defaultValue={task.sprintId ?? ""}>
                <option value="">Backlog (no sprint)</option>
                {sprintList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.status === "active" ? " (active)" : s.status === "completed" ? " (completed)" : ""}
                  </option>
                ))}
              </AutoSubmitSelect>
            </form>
          </Property>
        )}
        {project.productId && (
          <Property label="Version">
            <form action={setTaskRelease} className="space-y-1.5">
              <input type="hidden" name="taskId" value={task.id} />
              <AutoSubmitSelect className="input py-1.5" name="releaseId" defaultValue={task.releaseId ?? ""}>
                <option value="">No version</option>
                {versions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                    {r.status === "active" ? " (pipeline)" : r.status === "launched" ? " (released)" : ""}
                  </option>
                ))}
              </AutoSubmitSelect>
            </form>
            <form action={setTaskRelease} className="mt-1.5 flex gap-1.5">
              <input type="hidden" name="taskId" value={task.id} />
              <input className="input min-w-0 flex-1 py-1 text-sm" name="newVersion" placeholder="Or a new version, e.g. 1.0.17" aria-label="New version" />
              <button className="btn-secondary py-1 text-sm">Set</button>
            </form>
          </Property>
        )}
        {taskRelease && taskRelease.stages.length > 0 && (
          <Property label="Stage">
            <form action={setTaskStage}>
              <input type="hidden" name="taskId" value={task.id} />
              <AutoSubmitSelect className="input py-1.5" name="stage" defaultValue={task.stage}>
                <option value="">No stage</option>
                {taskRelease.stages.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </AutoSubmitSelect>
            </form>
          </Property>
        )}
        <Property label="Due date">
          <form action={updateTask}>
            <input type="hidden" name="id" value={task.id} />
            <AutoSubmitInput className="input py-1.5" type="date" name="dueDate" defaultValue={task.dueDate ?? ""} />
          </form>
        </Property>
        {project.fields.map((f) => (
          <Property key={f} label={f}>
            <form action={updateTaskProperty}>
              <input type="hidden" name="id" value={task.id} />
              <input type="hidden" name="field" value={f} />
              {project.fieldOptions[f]?.length ? (
                <AutoSubmitSelect className="input py-1.5" name="value" defaultValue={task.properties[f] ?? ""}>
                  <option value="">Empty</option>
                  {/* keep a value that isn't one of the choices visible */}
                  {task.properties[f] && !project.fieldOptions[f].includes(task.properties[f]) && (
                    <option value={task.properties[f]}>{task.properties[f]}</option>
                  )}
                  {project.fieldOptions[f].map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </AutoSubmitSelect>
              ) : (
              <SubmitOnBlurTextarea
                className="input py-1.5 text-sm"
                name="value"
                rows={Math.min(8, Math.max(1, Math.ceil((task.properties[f]?.length ?? 0) / 32)))}
                defaultValue={task.properties[f] ?? ""}
                placeholder="Empty"
              />
              )}
            </form>
          </Property>
        ))}
        <Property label="Linked doc">
          <form action={updateTask}>
            <input type="hidden" name="id" value={task.id} />
            <AutoSubmitSelect className="input py-1.5" name="linkedDocId" defaultValue={task.linkedDocId ?? ""}>
              <option value="">None</option>
              {docList.map((d) => (
                <option key={d.id} value={d.id}>{d.title || "Untitled"}</option>
              ))}
            </AutoSubmitSelect>
          </form>
          {linkedDoc && (
            <Link href={`/docs/${linkedDoc.id}`} className="mt-1 block text-sm text-blue-700 underline">
              Open “{linkedDoc.title || "Untitled"}”
            </Link>
          )}
        </Property>
        <div className="border-t border-stone-200 pt-4 text-xs text-stone-500">
          <p>Created by {row.creatorName ?? "unknown"}</p>
          <p>{task.createdAt.toLocaleString()}</p>
          {task.completedAt && <p>Completed {task.completedAt.toLocaleString()}</p>}
        </div>
        <form action={deleteTask}>
          <input type="hidden" name="id" value={task.id} />
          <ConfirmButton className="btn-danger w-full" message="Delete this task and its comments?">
            Delete task
          </ConfirmButton>
        </form>
      </aside>
    </div>
  );
}

function Property({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label">{label}</div>
      {children}
    </div>
  );
}
