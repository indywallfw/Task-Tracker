import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, docs, productMembers, products, projects, releases, tasks, users, type Release } from "@/db";
import { notifyUsers } from "./push";

/**
 * Releases are a product's versions (1.0.15, 2.0.0 …). Tasks in any of the product's
 * projects are labelled with the version they ship in. The one release marked active is
 * the product's Launch Readiness Pipeline (kind "launch") or, after launch, its update
 * pipeline (kind "update").
 */

export async function getReleases(productId: string) {
  return db
    .select()
    .from(releases)
    .where(eq(releases.productId, productId))
    .orderBy(sql`case ${releases.status} when 'active' then 0 when 'planned' then 1 else 2 end`, desc(releases.createdAt));
}

export async function getActiveRelease(productId: string) {
  const [r] = await db
    .select()
    .from(releases)
    .where(and(eq(releases.productId, productId), eq(releases.status, "active")))
    .orderBy(desc(releases.createdAt))
    .limit(1);
  return r;
}

export const releaseLabel = (r: Pick<Release, "version" | "name">) => (r.name ? `${r.version} · ${r.name}` : r.version);

/** Done and total task counts per release. */
export async function releaseCounts(releaseIds: string[]) {
  if (!releaseIds.length) return new Map<string, { done: number; total: number }>();
  const rows = await db
    .select({
      id: tasks.releaseId,
      total: sql<number>`count(*)::int`,
      done: sql<number>`count(*) filter (where ${tasks.status} = 'done')::int`,
    })
    .from(tasks)
    .where(inArray(tasks.releaseId, releaseIds))
    .groupBy(tasks.releaseId);
  return new Map(rows.map((r) => [r.id!, { done: r.done, total: r.total }]));
}

/** For the sidebar: each product's active pipeline with its percent done. */
export async function getPipelines() {
  const rows = await db
    .select({
      productId: releases.productId,
      releaseId: releases.id,
      version: releases.version,
      name: releases.name,
      kind: releases.kind,
      closed: products.pipelineClosed,
    })
    .from(releases)
    .innerJoin(products, eq(products.id, releases.productId))
    .where(eq(releases.status, "active"));
  const counts = await releaseCounts(rows.map((r) => r.releaseId));
  return rows.map((r) => {
    const c = counts.get(r.releaseId) ?? { done: 0, total: 0 };
    return { ...r, percent: c.total ? Math.round((c.done / c.total) * 100) : 0 };
  });
}

/**
 * Gate automation: a stage whose tasks are all done is marked passed (and un-passed if one
 * reopens). When a stage passes, the product's people are told, and with auto-advance on the
 * next stage's backlog tasks move to To do.
 */
export async function checkGates(taskIds: string[]) {
  const ids = [...new Set(taskIds)].filter(Boolean);
  if (!ids.length) return;
  const touched = await db
    .selectDistinct({ releaseId: tasks.releaseId })
    .from(tasks)
    .where(and(inArray(tasks.id, ids), isNotNull(tasks.releaseId)));
  for (const { releaseId } of touched) {
    const [r] = await db.select().from(releases).where(eq(releases.id, releaseId!));
    if (!r || !r.stages.length || r.status === "launched") continue;
    const rows = await db
      .select({ stage: tasks.stage, open: sql<number>`count(*) filter (where ${tasks.status} <> 'done')::int`, n: sql<number>`count(*)::int` })
      .from(tasks)
      .where(eq(tasks.releaseId, r.id))
      .groupBy(tasks.stage);
    const byStage = new Map(rows.map((x) => [x.stage, x]));
    const passed = r.stages.filter((s) => {
      const x = byStage.get(s);
      return x && x.n > 0 && x.open === 0;
    });
    const newly = passed.filter((s) => !r.passedStages.includes(s));
    if (newly.length === 0 && passed.length === r.passedStages.length) continue;
    await db.update(releases).set({ passedStages: passed }).where(eq(releases.id, r.id));
    for (const stage of newly) {
      const next = r.stages[r.stages.indexOf(stage) + 1];
      let advanced = 0;
      if (next && r.autoAdvance) {
        const moved = await db
          .update(tasks)
          .set({ status: "todo" })
          .where(and(eq(tasks.releaseId, r.id), eq(tasks.stage, next), eq(tasks.status, "backlog")))
          .returning({ id: tasks.id });
        advanced = moved.length;
      }
      const people = await db.select({ id: productMembers.userId }).from(productMembers).where(eq(productMembers.productId, r.productId));
      const [p] = await db.select({ name: products.name }).from(products).where(eq(products.id, r.productId));
      await notifyUsers(
        people.map((x) => x.id),
        "assigned",
        {
          title: `${p?.name ?? "Pipeline"} ${r.version}: ${stage} passed`,
          body: next ? `Next: ${next}${advanced ? ` (${advanced} task${advanced === 1 ? "" : "s"} moved to To do)` : ""}` : "Every stage has passed.",
          url: `/products/${r.productId}?tab=pipeline`,
          tag: `gate-${r.id}-${stage}`,
        },
      );
    }
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Writes (or rewrites) the release notes page from the release's finished tasks. */
export async function writeReleaseNotes(r: Release, userId: string) {
  const [p] = await db.select({ name: products.name }).from(products).where(eq(products.id, r.productId));
  const done = await db
    .select({ title: tasks.title, number: tasks.number, key: projects.key, project: projects.name, assignee: users.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(users, eq(users.id, tasks.assigneeId))
    .where(and(eq(tasks.releaseId, r.id), eq(tasks.status, "done")))
    .orderBy(asc(projects.name), asc(tasks.number));
  const groups = new Map<string, typeof done>();
  done.forEach((t) => groups.set(t.project, [...(groups.get(t.project) ?? []), t]));
  const when = (r.launchedAt ?? new Date()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const html = [
    `<p>${esc(p?.name ?? "")} ${esc(r.version)}${r.name ? ` (${esc(r.name)})` : ""}, released ${when}. ${done.length} task${done.length === 1 ? "" : "s"} completed.</p>`,
    ...[...groups].map(
      ([project, list]) =>
        `<h2>${esc(project)}</h2><ul>${list
          .map((t) => `<li><p>${esc(t.title)} (${t.key}-${t.number}${t.assignee ? `, ${esc(t.assignee)}` : ""})</p></li>`)
          .join("")}</ul>`,
    ),
  ].join("");
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const title = `Release notes: ${p?.name ?? ""} ${r.version}`.trim();
  if (r.notesDocId) {
    await db.update(docs).set({ title, content: html, contentText: text, updatedById: userId }).where(eq(docs.id, r.notesDocId));
    return r.notesDocId;
  }
  const [doc] = await db
    .insert(docs)
    .values({ title, icon: "🚀", content: html, contentText: text, productId: r.productId, createdById: userId, updatedById: userId, position: Date.now() })
    .returning({ id: docs.id });
  await db.update(releases).set({ notesDocId: doc.id }).where(eq(releases.id, r.id));
  return doc.id;
}

/** Health of a product's active pipeline, for the morning summary. */
export async function pipelineHealth(productIds: string[], today: string) {
  if (!productIds.length) return [];
  const active = await db
    .select({ id: releases.id, version: releases.version, product: products.name })
    .from(releases)
    .innerJoin(products, eq(products.id, releases.productId))
    .where(and(inArray(releases.productId, productIds), eq(releases.status, "active"), eq(products.archived, false)));
  const out: string[] = [];
  for (const r of active) {
    const [c] = await db
      .select({
        total: sql<number>`count(*)::int`,
        done: sql<number>`count(*) filter (where ${tasks.status} = 'done')::int`,
        overdue: sql<number>`count(*) filter (where ${tasks.status} <> 'done' and ${tasks.priority} in ('urgent','high') and ${tasks.dueDate} < ${today})::int`,
        unowned: sql<number>`count(*) filter (where ${tasks.status} <> 'done' and ${tasks.priority} in ('urgent','high') and ${tasks.assigneeId} is null)::int`,
      })
      .from(tasks)
      .where(eq(tasks.releaseId, r.id));
    if (!c.total) continue;
    const bits = [`${Math.round((c.done / c.total) * 100)}% ready`];
    if (c.overdue) bits.push(`${c.overdue} overdue P0/P1`);
    if (c.unowned) bits.push(`${c.unowned} P0/P1 without an owner`);
    out.push(`${r.product} ${r.version}: ${bits.join(", ")}`);
  }
  return out;
}
