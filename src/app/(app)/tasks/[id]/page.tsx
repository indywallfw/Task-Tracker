import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { comments, db, docs, leads, projects, sprints, taskContributors, taskDependencies, tasks, users } from "@/db";
import { requireUser } from "@/lib/auth";
import { getActiveUsers } from "@/lib/data";
import { PRIORITIES, isClosed } from "@/lib/constants";
import {
  addComment,
  addSubtask,
  addTaskDependency,
  deleteComment,
  deleteTask,
  mergeTask,
  removeTaskDependency,
  setTaskBlocked,
  setTaskContributors,
  setTaskWaiting,
  updateTask,
} from "@/actions/tasks";
import { queryTasks } from "@/lib/tasks-query";
import { BlockedChip, DueDate, formatHours, StatusPill } from "@/components/task-bits";
import { DueDatePicker, StatusPicker } from "@/components/task-planning";
import { updateTaskProperty } from "@/actions/task-properties";
import { setTaskRelease, setTaskStage } from "@/actions/releases";
import { releaseOptions } from "@/components/pipeline-tab";
import { setTaskSprint } from "@/actions/products";
import { ActionForm } from "@/components/action-form";
import { AutoSubmitInput, AutoSubmitSelect, SubmitOnBlurInput, SubmitOnBlurTextarea } from "@/components/auto-submit";
import { Avatar } from "@/components/avatar";
import { ConfirmButton } from "@/components/confirm-button";
import { TaskDescription } from "@/components/task-description";
import { waitingAge } from "@/components/waiting-chip";

const creator = alias(users, "creator");
const parentTask = alias(tasks, "parent_task");
const otherTask = alias(tasks, "other_task");
const otherOwner = alias(users, "other_owner");

const isId = (v: string) => z.string().uuid().safeParse(v).success;

export async function generateMetadata({ params }: PageProps<"/tasks/[id]">) {
  const { id } = await params;
  if (!isId(id)) return {};
  const [t] = await db.select({ title: tasks.title }).from(tasks).where(eq(tasks.id, id));
  return { title: t?.title ?? "Task" };
}

export default async function TaskPage({ params, searchParams }: PageProps<"/tasks/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const notice = (await searchParams).notice;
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
  // sub-tasks, what it depends on, what depends on it, and who works on it
  const linkCols = {
    id: otherTask.id,
    number: otherTask.number,
    title: otherTask.title,
    status: otherTask.status,
    key: projects.key,
    owner: otherOwner.name,
  };
  const [parent, subtasks, dependsOn, blocks, contributors, mergedInto] = await Promise.all([
    task.parentId
      ? db
          .select({ id: parentTask.id, number: parentTask.number, title: parentTask.title })
          .from(parentTask)
          .where(eq(parentTask.id, task.parentId))
          .then((r) => r[0])
      : undefined,
    queryTasks([eq(tasks.parentId, id)]).then((r) => r.sort((a, b) => a.number - b.number)),
    db
      .select(linkCols)
      .from(taskDependencies)
      .innerJoin(otherTask, eq(otherTask.id, taskDependencies.dependsOnId))
      .innerJoin(projects, eq(projects.id, otherTask.projectId))
      .leftJoin(otherOwner, eq(otherOwner.id, otherTask.assigneeId))
      .where(eq(taskDependencies.taskId, id))
      .orderBy(asc(taskDependencies.createdAt)),
    db
      .select(linkCols)
      .from(taskDependencies)
      .innerJoin(otherTask, eq(otherTask.id, taskDependencies.taskId))
      .innerJoin(projects, eq(projects.id, otherTask.projectId))
      .leftJoin(otherOwner, eq(otherOwner.id, otherTask.assigneeId))
      .where(eq(taskDependencies.dependsOnId, id))
      .orderBy(asc(taskDependencies.createdAt)),
    db.select({ userId: taskContributors.userId }).from(taskContributors).where(eq(taskContributors.taskId, id)).then((r) => r.map((c) => c.userId)),
    task.mergedIntoId
      ? db
          .select({ id: otherTask.id, number: otherTask.number, key: projects.key })
          .from(otherTask)
          .innerJoin(projects, eq(projects.id, otherTask.projectId))
          .where(eq(otherTask.id, task.mergedIntoId))
          .then((r) => r[0])
      : undefined,
  ]);
  const openDeps = dependsOn.filter((d) => !isClosed(d.status));
  const subOpen = subtasks.filter((t) => !isClosed(t.status)).length;
  const subEstimate = subtasks.reduce((sum, t) => sum + (t.estimateHours ?? 0), 0);
  const closed = isClosed(task.status);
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
          {parent && (
            <>
              {" / "}
              <Link href={`/tasks/${parent.id}`} className="hover:underline" title={parent.title}>
                <span className="font-mono">{project.key}-{parent.number}</span>
              </Link>
            </>
          )}
          {" / "}
          <span className="font-mono">{project.key}-{task.number}</span>
          {parent && <span className="ml-2 text-xs">(sub-task)</span>}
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

        {typeof notice === "string" && notice && (
          <p className="mb-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{notice}</p>
        )}
        {mergedInto && (
          <p className="mb-3 rounded bg-stone-100 px-3 py-2 text-sm text-stone-700 ring-1 ring-stone-200">
            This was a duplicate, merged into{" "}
            <Link href={`/tasks/${mergedInto.id}`} className="font-mono font-medium underline">
              {mergedInto.key}-{mergedInto.number}
            </Link>
            . Its comments, sub-tasks and links are there now.
          </p>
        )}
        {!closed && (openDeps.length > 0 || task.blockedReason) && (
          <div className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200">
            <span className="font-medium">Blocked</span>
            {openDeps.length > 0 && (
              <>
                {" by "}
                {openDeps.map((d, i) => (
                  <span key={d.id}>
                    {i > 0 && ", "}
                    <Link href={`/tasks/${d.id}`} className="font-mono underline">
                      {d.key}-{d.number}
                    </Link>
                  </span>
                ))}
              </>
            )}
            {task.blockedReason && <>{openDeps.length ? "; also " : ": "}{task.blockedReason}</>}
          </div>
        )}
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

        {!task.parentId && (
          <section className="mt-10">
            <div className="mb-3 flex items-baseline gap-3">
              <h2 className="text-sm font-medium text-stone-700">Sub-tasks</h2>
              {subtasks.length > 0 && (
                <span className="text-xs text-stone-500">
                  {subtasks.length - subOpen} of {subtasks.length} finished
                  {subEstimate > 0 && <> · {formatHours(subEstimate)} estimated</>}
                </span>
              )}
            </div>
            {subtasks.length > 0 && (
              <>
                <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${Math.round(((subtasks.length - subOpen) / subtasks.length) * 100)}%` }}
                  />
                </div>
                <ul className="card mb-3 divide-y divide-stone-100">
                  {subtasks.map((t) => (
                    <li key={t.id}>
                      <Link href={`/tasks/${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm hover:bg-stone-50">
                        <span className="w-16 shrink-0 font-mono text-xs text-stone-400">
                          {t.projectKey}-{t.number}
                        </span>
                        <span className={`min-w-0 flex-1 truncate ${isClosed(t.status) ? "text-stone-400 line-through" : ""}`}>{t.title}</span>
                        <BlockedChip status={t.status} count={t.blockingCount} reason={t.blockedReason} />
                        {t.estimateHours !== null && <span className="text-xs text-stone-500">{formatHours(t.estimateHours)}</span>}
                        <DueDate date={t.dueDate} done={isClosed(t.status)} />
                        <StatusPill status={t.status} />
                        <Avatar name={t.assigneeName} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <ActionForm action={addSubtask} submitLabel="Add sub-task" className="flex flex-wrap items-center gap-2" resetOnSuccess>
              <input type="hidden" name="parentId" value={task.id} />
              <input className="input min-w-48 flex-1 py-1.5" name="title" placeholder="New sub-task" aria-label="Sub-task title" maxLength={300} />
              <select className="input w-auto py-1.5" name="assigneeId" defaultValue="" aria-label="Sub-task owner">
                <option value="">No owner</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input className="input w-20 py-1.5" name="estimateHours" inputMode="decimal" placeholder="Hours" aria-label="Estimated hours" />
            </ActionForm>
          </section>
        )}

        <section className="mt-10">
          <h2 className="mb-3 text-sm font-medium text-stone-700">Dependencies</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="label">Can&apos;t start until these are done</div>
              <DepList
                rows={dependsOn}
                empty="Nothing."
                remove={(d) => (
                  <form action={removeTaskDependency}>
                    <input type="hidden" name="taskId" value={task.id} />
                    <input type="hidden" name="dependsOnId" value={d.id} />
                    <button className="text-xs text-stone-400 hover:text-red-700" aria-label={`Remove ${d.key}-${d.number}`}>
                      Remove
                    </button>
                  </form>
                )}
              />
              <ActionForm action={addTaskDependency} submitLabel="Add" className="mt-2 flex items-center gap-2" resetOnSuccess>
                <input type="hidden" name="taskId" value={task.id} />
                <input className="input w-36 py-1.5 font-mono text-sm uppercase" name="ref" placeholder="e.g. OPS-12" aria-label="Task it depends on" />
              </ActionForm>
            </div>
            <div>
              <div className="label">Waiting on this task</div>
              <DepList rows={blocks} empty="Nothing." />
            </div>
          </div>
        </section>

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
          <StatusPicker action={updateTask} id={task.id} status={task.status} staleReason={task.staleReason} />
        </Property>
        <Property label="Owner">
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
        <Property label="Contributors">
          <details className="group">
            <summary className="input flex cursor-pointer list-none items-center gap-1 py-1.5 text-sm">
              {contributors.length ? (
                <span className="truncate">{people.filter((p) => contributors.includes(p.id)).map((p) => p.name).join(", ")}</span>
              ) : (
                <span className="text-stone-400">Nobody else</span>
              )}
              <span className="ml-auto text-stone-400 group-open:rotate-180">▾</span>
            </summary>
            <form action={setTaskContributors} className="mt-1.5 space-y-1 rounded border border-stone-200 p-2">
              <input type="hidden" name="taskId" value={task.id} />
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {people
                  .filter((p) => p.id !== task.assigneeId)
                  .map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="userId" value={p.id} defaultChecked={contributors.includes(p.id)} />
                      {p.name}
                    </label>
                  ))}
              </div>
              <button className="btn-secondary w-full py-1 text-sm">Save</button>
            </form>
          </details>
        </Property>
        <div className="grid grid-cols-2 gap-3">
          <Property label="Estimate (h)">
            <form action={updateTask}>
              <input type="hidden" name="id" value={task.id} />
              <SubmitOnBlurInput
                className="input py-1.5"
                name="estimateHours"
                inputMode="decimal"
                defaultValue={task.estimateHours ?? ""}
                placeholder={subEstimate ? String(subEstimate) : "–"}
                aria-label="Estimated hours"
              />
            </form>
          </Property>
          <Property label="Actual (h)">
            <form action={updateTask}>
              <input type="hidden" name="id" value={task.id} />
              <SubmitOnBlurInput
                className="input py-1.5"
                name="actualHours"
                inputMode="decimal"
                defaultValue={task.actualHours ?? ""}
                placeholder="–"
                aria-label="Hours spent"
              />
            </form>
          </Property>
        </div>
        {subEstimate > 0 && <p className="-mt-3 text-xs text-stone-500">Sub-tasks add up to {formatHours(subEstimate)}.</p>}
        <Property label="Waiting on">
          {task.waitingOnId && !closed && (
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
        <Property label="Blocked by something else">
          {task.blockedReason ? (
            <form action={setTaskBlocked} className="space-y-1.5">
              <input type="hidden" name="taskId" value={task.id} />
              <p className="rounded bg-red-50 px-2 py-1 text-xs text-red-800 ring-1 ring-red-200">
                {task.blockedReason}
                {task.blockedSince && <span className="text-red-600"> · {waitingAge(task.blockedSince)}</span>}
              </p>
              <button name="clear" value="1" className="btn-secondary w-full py-1 text-sm">
                Unblock
              </button>
            </form>
          ) : (
            <form action={setTaskBlocked} className="flex gap-1.5">
              <input type="hidden" name="taskId" value={task.id} />
              <input
                className="input min-w-0 flex-1 py-1 text-sm"
                name="blockedReason"
                placeholder="e.g. client sign-off"
                aria-label="Blocked by"
                maxLength={200}
              />
              <button className="btn-secondary py-1 text-sm">Set</button>
            </form>
          )}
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
        <Property label="Start date">
          <form action={updateTask}>
            <input type="hidden" name="id" value={task.id} />
            <AutoSubmitInput className="input py-1.5" type="date" name="startDate" defaultValue={task.startDate ?? ""} aria-label="Start date" />
          </form>
        </Property>
        <Property label="Due date">
          <DueDatePicker action={updateTask} id={task.id} due={task.dueDate} closed={closed} />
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
        {!task.mergedIntoId && (
          <details className="rounded border border-stone-200 p-2 text-sm">
            <summary className="cursor-pointer text-stone-600">Merge duplicate</summary>
            <p className="mt-2 text-xs text-stone-500">
              If this task duplicates another, merge it into that one. Its comments, sub-tasks, dependencies, people and hours move
              there, and this one closes as stale.
            </p>
            <ActionForm action={mergeTask} submitLabel="Merge into it" className="mt-2 space-y-2">
              <input type="hidden" name="id" value={task.id} />
              <input className="input py-1.5 font-mono text-sm uppercase" name="ref" placeholder="Task to keep, e.g. OPS-12" aria-label="Task to keep" />
            </ActionForm>
          </details>
        )}
        <form action={deleteTask}>
          <input type="hidden" name="id" value={task.id} />
          <ConfirmButton className="btn-danger w-full" message={subtasks.length ? `Delete this task, its ${subtasks.length} sub-task${subtasks.length === 1 ? "" : "s"} and comments?` : "Delete this task and its comments?"}>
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

type DepRow = { id: string; number: number; title: string; status: string; key: string; owner: string | null };

/** Linked tasks (dependencies) with their status and owner. */
function DepList({ rows, empty, remove }: { rows: DepRow[]; empty: string; remove?: (d: DepRow) => React.ReactNode }) {
  if (!rows.length) return <p className="text-sm text-stone-400">{empty}</p>;
  return (
    <ul className="card divide-y divide-stone-100">
      {rows.map((d) => (
        <li key={d.id} className="flex items-center gap-2 px-3 py-2 text-sm">
          <Link href={`/tasks/${d.id}`} className="flex min-w-0 flex-1 items-center gap-2 hover:underline">
            <span className="shrink-0 font-mono text-xs text-stone-400">
              {d.key}-{d.number}
            </span>
            <span className={`truncate ${isClosed(d.status) ? "text-stone-400 line-through" : ""}`}>{d.title}</span>
          </Link>
          <StatusPill status={d.status} />
          {d.owner && <Avatar name={d.owner} />}
          {remove?.(d)}
        </li>
      ))}
    </ul>
  );
}
