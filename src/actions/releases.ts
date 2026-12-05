"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db, products, projects, releases, tasks } from "@/db";
import { requireUser } from "@/lib/auth";
import { checkGates, writeReleaseNotes } from "@/lib/releases";
import type { FormState } from "./auth";
import { openTask } from "@/lib/task-graph";

const id = z.uuid();
const version = z.string().trim().min(1, "Give the version a number, e.g. 1.0.16").max(40);
const lines = (v: FormDataEntryValue | null) =>
  [...new Set(String(v ?? "").split("\n").map((l) => l.trim().slice(0, 80)).filter(Boolean))].slice(0, 20);

function refresh(productId: string) {
  revalidatePath("/", "layout");
  revalidatePath(`/products/${productId}`);
}

/** Finds the product's release with this version, or creates it as planned. */
async function versionFor(productId: string, v: string) {
  const [found] = await db
    .select({ id: releases.id })
    .from(releases)
    .where(and(eq(releases.productId, productId), eq(releases.version, v)));
  if (found) return found.id;
  const [r] = await db.insert(releases).values({ productId, version: v }).returning({ id: releases.id });
  return r.id;
}

export async function createRelease(_: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const productId = id.parse(formData.get("productId"));
  const v = version.safeParse(formData.get("version"));
  if (!v.success) return { error: v.error.issues[0].message };
  const [dupe] = await db.select({ id: releases.id }).from(releases).where(and(eq(releases.productId, productId), eq(releases.version, v.data)));
  if (dupe) return { error: `There is already a ${v.data}.` };
  await db.insert(releases).values({
    productId,
    version: v.data,
    name: String(formData.get("name") ?? "").trim().slice(0, 80),
  });
  refresh(productId);
  return { ok: `Added ${v.data}.` };
}

export async function updateRelease(formData: FormData) {
  await requireUser();
  const releaseId = id.parse(formData.get("id"));
  const v = version.parse(formData.get("version"));
  const target = String(formData.get("targetDate") ?? "");
  const stages = lines(formData.get("stages"));
  const [r] = await db
    .update(releases)
    .set({
      version: v,
      name: String(formData.get("name") ?? "").trim().slice(0, 80),
      targetDate: /^\d{4}-\d{2}-\d{2}$/.test(target) ? target : null,
      stages,
      autoAdvance: formData.get("autoAdvance") === "on",
    })
    .where(eq(releases.id, releaseId))
    .returning();
  if (!r) return;
  // a stage that was renamed or removed: its tasks lose it
  const kept = await db.select({ id: tasks.id, stage: tasks.stage }).from(tasks).where(and(eq(tasks.releaseId, r.id), ne(tasks.stage, "")));
  const orphaned = kept.filter((t) => !stages.includes(t.stage)).map((t) => t.id);
  if (orphaned.length) await db.update(tasks).set({ stage: "" }).where(inArray(tasks.id, orphaned));
  const all = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.releaseId, r.id));
  await checkGates(all.map((t) => t.id));
  refresh(r.productId);
}

/**
 * The Launched button: marks the release shipped today, writes its release notes and
 * deals with unfinished tasks (moved to the next version, or just unlabelled).
 */
export async function launchRelease(formData: FormData) {
  const user = await requireUser();
  const releaseId = id.parse(formData.get("id"));
  const [r] = await db.select().from(releases).where(eq(releases.id, releaseId));
  if (!r || r.status === "launched") return;
  const carry = formData.get("carry") === "drop" ? "drop" : "next";
  const nextVersion = String(formData.get("nextVersion") ?? "").trim().slice(0, 40);

  const [launched] = await db
    .update(releases)
    .set({ status: "launched", launchedAt: new Date() })
    .where(eq(releases.id, r.id))
    .returning();
  const open = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.releaseId, r.id), openTask()));
  if (open.length) {
    const ids = open.map((t) => t.id);
    if (carry === "next" && nextVersion) {
      const nextId = await versionFor(r.productId, nextVersion);
      await db.update(tasks).set({ releaseId: nextId }).where(inArray(tasks.id, ids));
      // the carried tasks keep their stage, so the next version gets the stages still to pass
      const [next] = await db.select({ stages: releases.stages }).from(releases).where(eq(releases.id, nextId));
      if (next && !next.stages.length && r.stages.length) {
        await db.update(releases).set({ stages: r.stages.filter((s) => !r.passedStages.includes(s)) }).where(eq(releases.id, nextId));
      }
    } else {
      await db.update(tasks).set({ releaseId: null, stage: "" }).where(inArray(tasks.id, ids));
    }
  }
  await writeReleaseNotes(launched, user.id);
  refresh(r.productId);
}

/** After launch: makes a version the product's active update pipeline (an existing planned one, or a new one). */
export async function startUpdatePipeline(_: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const productId = id.parse(formData.get("productId"));
  const pick = String(formData.get("releaseId") ?? "");
  let releaseId: string;
  if (pick && pick !== "new") {
    releaseId = id.parse(pick);
  } else {
    const v = version.safeParse(formData.get("version"));
    if (!v.success) return { error: v.error.issues[0].message };
    releaseId = await versionFor(productId, v.data);
  }
  await db
    .update(releases)
    .set({ status: "planned" })
    .where(and(eq(releases.productId, productId), eq(releases.status, "active")));
  await db.update(releases).set({ status: "active", kind: "update" }).where(eq(releases.id, releaseId));
  await db.update(products).set({ pipelineClosed: false }).where(eq(products.id, productId));
  refresh(productId);
  return { ok: "Update pipeline started." };
}

export async function setPipelineClosed(formData: FormData) {
  await requireUser();
  const productId = id.parse(formData.get("productId"));
  await db.update(products).set({ pipelineClosed: formData.get("closed") === "true" }).where(eq(products.id, productId));
  refresh(productId);
}

export async function rewriteReleaseNotes(formData: FormData) {
  const user = await requireUser();
  const [r] = await db.select().from(releases).where(eq(releases.id, id.parse(formData.get("id"))));
  if (!r) return;
  await writeReleaseNotes(r, user.id);
  refresh(r.productId);
}

/** A task's version: pick an existing one, type a new one, or clear it. Works for done tasks too. */
export async function setTaskRelease(formData: FormData) {
  await requireUser();
  const taskId = id.parse(formData.get("taskId"));
  const [t] = await db
    .select({ productId: projects.productId, releaseId: tasks.releaseId })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(eq(tasks.id, taskId));
  if (!t?.productId) return;
  const typed = String(formData.get("newVersion") ?? "").trim().slice(0, 40);
  const pick = String(formData.get("releaseId") ?? "");
  const releaseId = typed ? await versionFor(t.productId, typed) : pick ? id.parse(pick) : null;
  await db
    .update(tasks)
    .set({ releaseId, ...(releaseId !== t.releaseId && { stage: "" }) })
    .where(eq(tasks.id, taskId));
  await checkGates([taskId]);
  if (t.releaseId) {
    // the version it left may now have a stage complete
    const [left] = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.releaseId, t.releaseId)).limit(1);
    if (left) await checkGates([left.id]);
  }
  revalidatePath(`/tasks/${taskId}`);
  refresh(t.productId);
}

export async function setTaskStage(formData: FormData) {
  await requireUser();
  const taskId = id.parse(formData.get("taskId"));
  const stage = String(formData.get("stage") ?? "").trim().slice(0, 80);
  await db.update(tasks).set({ stage }).where(eq(tasks.id, taskId));
  await checkGates([taskId]);
  revalidatePath(`/tasks/${taskId}`);
  revalidatePath("/", "layout");
}

/** Labels several of the product's tasks with a release (from the pipeline's "Add tasks" picker). */
export async function addTasksToRelease(formData: FormData) {
  await requireUser();
  const releaseId = id.parse(formData.get("releaseId"));
  const ids = formData.getAll("taskId").map((v) => id.parse(v));
  const stage = String(formData.get("stage") ?? "").trim().slice(0, 80);
  if (!ids.length) return;
  const [r] = await db.select({ productId: releases.productId }).from(releases).where(eq(releases.id, releaseId));
  await db.update(tasks).set({ releaseId, stage }).where(inArray(tasks.id, ids));
  await checkGates(ids);
  if (r) refresh(r.productId);
}

export async function setProjectDefaultAssignee(formData: FormData) {
  await requireUser();
  const projectId = id.parse(formData.get("projectId"));
  const raw = String(formData.get("assigneeId") ?? "");
  await db
    .update(projects)
    .set({ defaultAssigneeId: raw ? id.parse(raw) : null })
    .where(eq(projects.id, projectId));
  revalidatePath(`/projects/${projectId}`);
}
