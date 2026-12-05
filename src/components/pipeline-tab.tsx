import Link from "next/link";
import { eq, isNull, ne, or } from "drizzle-orm";
import { projects, tasks } from "@/db";
import { getReleases, releaseCounts, releaseLabel } from "@/lib/releases";
import { queryTasks } from "@/lib/tasks-query";
import { STATUSES, formatDate } from "@/lib/constants";
import { toISO } from "@/lib/recurrence";
import {
  addTasksToRelease,
  createRelease,
  launchRelease,
  rewriteReleaseNotes,
  setPipelineClosed,
  startUpdatePipeline,
  updateRelease,
} from "@/actions/releases";
import { ActionForm } from "./action-form";
import { ConfirmButton } from "./confirm-button";
import { Kanban, type BoardOrder } from "./kanban";
import { openTask } from "@/lib/task-graph";

/** Next patch version: 1.0.16 -> 1.0.17, 2.0.0 -> 2.0.1; anything else gets ".1". */
function bump(v: string) {
  const m = v.match(/^(.*?)(\d+)$/);
  return m ? `${m[1]}${Number(m[2]) + 1}` : `${v}.1`;
}

/**
 * The product's Launch Readiness Pipeline: the active release, its stages (gates) as boards,
 * the Launched button, and afterwards Update pipeline. Below it, every version of the product.
 */
export async function PipelineTab({
  productId,
  closed,
  order,
  orderHref,
}: {
  productId: string;
  closed: boolean;
  order: BoardOrder;
  orderHref: (o: BoardOrder) => string;
}) {
  const all = await getReleases(productId);
  const active = all.find((r) => r.status === "active");
  const counts = await releaseCounts(all.map((r) => r.id));
  const hasLaunched = all.some((r) => r.kind === "launch" && r.status === "launched");

  const [rows, candidates] = active
    ? await Promise.all([
        queryTasks([eq(tasks.releaseId, active.id)]),
        queryTasks([
          eq(projects.productId, productId),
          openTask(),
          or(isNull(tasks.releaseId), ne(tasks.releaseId, active.id))!,
          eq(projects.archived, false),
        ]),
      ])
    : [[], []];
  const c = active ? (counts.get(active.id) ?? { done: 0, total: 0 }) : { done: 0, total: 0 };
  const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
  const openCount = c.total - c.done;
  const planned = all.filter((r) => r.status === "planned");

  return (
    <div className="space-y-8">
      {active ? (
        <section>
          <div className="flex flex-wrap items-start gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">
                  {active.kind === "launch" ? "Launch Readiness Pipeline" : "Update pipeline"}: {releaseLabel(active)}
                </h2>
                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
                  {active.kind === "launch" ? "First launch" : "Update"}
                </span>
              </div>
              <div className="mt-1 text-sm text-stone-500">
                {active.targetDate ? `Target ${formatDate(active.targetDate)} · ` : ""}
                {c.done}/{c.total} tasks done
                {active.stages.length > 0 &&
                  ` · ${active.passedStages.length}/${active.stages.length} stages passed`}
              </div>
              <div className="mt-2 h-2 max-w-md overflow-hidden rounded-full bg-stone-200">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-1 text-xs text-stone-500">{pct}% ready</div>
            </div>
            <details className="w-full max-w-sm">
              <summary className="btn cursor-pointer list-none text-center">
                {active.kind === "launch" ? "🚀 Launched" : `✓ Released ${active.version}`}
              </summary>
              <form action={launchRelease} className="card mt-2 space-y-3 p-4 text-sm">
                <input type="hidden" name="id" value={active.id} />
                <p>
                  Marks {active.version} as released today and writes its release notes from the finished tasks.
                </p>
                {openCount > 0 && (
                  <fieldset className="space-y-2">
                    <legend className="mb-1 font-medium">
                      {openCount} task{openCount === 1 ? " is" : "s are"} not done:
                    </legend>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="carry" value="next" defaultChecked /> Move to
                      <input className="input w-28 py-1" name="nextVersion" defaultValue={bump(active.version)} aria-label="Next version" />
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="carry" value="drop" /> Leave them without a version
                    </label>
                  </fieldset>
                )}
                <ConfirmButton className="btn w-full" message={`Mark ${active.version} as released? This can't be undone.`}>
                  Confirm release
                </ConfirmButton>
              </form>
            </details>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-stone-500">
            {active.stages.length > 0 && <span>One board per stage.</span>}
            <span>Order:</span>
            <div className="flex rounded-md border border-stone-300 bg-white p-0.5">
              {(["priority", "manual"] as const).map((o) => (
                <Link
                  key={o}
                  href={orderHref(o)}
                  className={`rounded px-2.5 py-0.5 ${order === o ? "bg-stone-900 text-white" : "text-stone-600"}`}
                >
                  {o === "priority" ? "Priority (P0 first)" : "Manual"}
                </Link>
              ))}
            </div>
            {active.passedStages.length > 0 && (
              <span className="text-xs text-emerald-700">Passed: {active.passedStages.join(", ")}</span>
            )}
          </div>

          <div className="mt-3">
            {rows.length ? (
              <Kanban
                tasks={rows}
                statuses={STATUSES.map((s) => ({ value: s.value, label: s.label, dot: s.dot }))}
                groups={active.stages.length ? { field: "@stage", values: active.stages } : undefined}
                noneLabel="No stage"
                order={order}
                showVersion={false}
              />
            ) : (
              <p className="text-sm text-stone-500">No tasks in {active.version} yet. Add some below.</p>
            )}
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <section className="card p-4">
              <h3 className="mb-2 font-medium">Add tasks to {active.version}</h3>
              {candidates.length ? (
                <form action={addTasksToRelease} className="space-y-2">
                  <input type="hidden" name="releaseId" value={active.id} />
                  <select className="input h-40" name="taskId" multiple aria-label="Tasks" required>
                    {candidates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.projectKey}-{t.number} {t.title}
                        {t.version ? ` (now ${t.version})` : ""}
                      </option>
                    ))}
                  </select>
                  {active.stages.length > 0 && (
                    <select className="input" name="stage" defaultValue="" aria-label="Stage">
                      <option value="">No stage</option>
                      {active.stages.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  )}
                  <p className="text-xs text-stone-500">Ctrl or Cmd + click to pick several.</p>
                  <button className="btn-secondary">Add to {active.version}</button>
                </form>
              ) : (
                <p className="text-sm text-stone-500">Every open task of this product is already in {active.version}.</p>
              )}
            </section>
            <section className="card p-4">
              <h3 className="mb-2 font-medium">Pipeline settings</h3>
              <form action={updateRelease} key={active.updatedAt.getTime()} className="space-y-2 text-sm">
                <input type="hidden" name="id" value={active.id} />
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="label">Version</span>
                    <input className="input" name="version" defaultValue={active.version} required />
                  </label>
                  <label>
                    <span className="label">Name</span>
                    <input className="input" name="name" defaultValue={active.name} placeholder="e.g. Launch" />
                  </label>
                </div>
                <label className="block">
                  <span className="label">Target date</span>
                  <input className="input" type="date" name="targetDate" defaultValue={active.targetDate ?? ""} />
                </label>
                <label className="block">
                  <span className="label">Stages (gates), one per line, in order</span>
                  <textarea className="input font-mono text-xs" name="stages" rows={4} defaultValue={active.stages.join("\n")} />
                </label>
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="autoAdvance" defaultChecked={active.autoAdvance} className="mt-0.5" />
                  <span>When a stage passes, move the next stage&apos;s backlog tasks to To do</span>
                </label>
                <button className="btn-secondary">Save</button>
              </form>
            </section>
          </div>
        </section>
      ) : (
        <section className="card max-w-xl p-4">
          <h2 className="mb-1 font-medium">{hasLaunched ? "Update pipeline" : "Launch Readiness Pipeline"}</h2>
          <p className="mb-3 text-sm text-stone-500">
            {hasLaunched
              ? "Launched. Start the pipeline for the next update when you're ready."
              : "No pipeline is running. Start one for the version you're working towards."}
          </p>
          <ActionForm action={startUpdatePipeline} submitLabel={hasLaunched ? "Update pipeline" : "Start pipeline"} className="space-y-2">
            <input type="hidden" name="productId" value={productId} />
            {planned.length > 0 && (
              <select className="input" name="releaseId" defaultValue={planned[planned.length - 1].id} aria-label="Version">
                {planned.map((r) => (
                  <option key={r.id} value={r.id}>{releaseLabel(r)}</option>
                ))}
                <option value="new">A new version…</option>
              </select>
            )}
            <input className="input" name="version" placeholder="New version, e.g. 1.0.17" defaultValue={all[0] ? bump(all[0].version) : "1.0.0"} />
          </ActionForm>
        </section>
      )}

      <section className="flex flex-wrap items-center gap-3 text-sm">
        <form action={setPipelineClosed}>
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="closed" value={closed ? "false" : "true"} />
          <button className="btn-secondary">{closed ? "Show in the sidebar" : "Close section in the sidebar"}</button>
        </form>
        <span className="text-xs text-stone-500">
          {closed ? "The pipeline is hidden from the sidebar." : "Close it once launched if you don't need it day to day."}
        </span>
      </section>

      <section>
        <h2 className="mb-2 font-medium">Versions</h2>
        <ul className="card divide-y divide-stone-100">
          {all.map((r) => {
            const n = counts.get(r.id) ?? { done: 0, total: 0 };
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <Link href={`/products/${productId}?tab=tasks&version=${encodeURIComponent(r.version)}`} className="font-medium hover:underline">
                  {releaseLabel(r)}
                </Link>
                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
                  {r.status === "launched"
                    ? `Released${r.launchedAt ? ` ${formatDate(toISO(r.launchedAt))}` : ""}`
                    : r.status === "active"
                      ? "In the pipeline"
                      : "Planned"}
                </span>
                <span className="text-xs text-stone-500">
                  {n.done}/{n.total} done
                </span>
                <span className="ml-auto flex items-center gap-3">
                  {r.notesDocId && (
                    <Link href={`/docs/${r.notesDocId}`} className="text-xs text-blue-700 hover:underline">
                      Release notes
                    </Link>
                  )}
                  {r.status === "launched" && (
                    <form action={rewriteReleaseNotes}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="text-xs text-stone-500 hover:text-stone-800">
                        {r.notesDocId ? "Rewrite notes" : "Write notes"}
                      </button>
                    </form>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <ActionForm action={createRelease} submitLabel="Add version" className="mt-3 flex flex-wrap items-end gap-2" resetOnSuccess>
          <input type="hidden" name="productId" value={productId} />
          <input className="input w-32" name="version" placeholder="e.g. 2.1.0" aria-label="Version" required />
          <input className="input w-48" name="name" placeholder="Name (optional)" aria-label="Name" />
        </ActionForm>
      </section>
    </div>
  );
}

/** Small helper for pages: the product's versions for pickers. */
export async function releaseOptions(productId: string | null) {
  if (!productId) return [];
  return (await getReleases(productId)).map((r) => ({ id: r.id, label: releaseLabel(r), status: r.status, stages: r.stages }));
}

