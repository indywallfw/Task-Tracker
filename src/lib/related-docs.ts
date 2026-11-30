import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db, docs, products, projects, tasks } from "@/db";

export type RelatedDoc = { id: string; title: string; icon: string | null };
export type RelatedGroup = { label: string; href?: string; docs: RelatedDoc[] };

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DOC_LINK = new RegExp(`/docs/(${UUID})`, "gi");
const isId = (v: string) => z.uuid().safeParse(v).success;

/** Ids of doc pages linked from rich text or plain text (e.g. href="/docs/<id>" or a full URL). */
export function docLinksIn(...texts: (string | null | undefined)[]) {
  const ids = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(DOC_LINK)) ids.add(m[1].toLowerCase());
  return [...ids];
}

/** Every page in the subtrees under the given pages (not including them). */
export async function descendantIds(rootIds: string[]) {
  if (!rootIds.length) return [];
  const all = await db.select({ id: docs.id, parentId: docs.parentId }).from(docs);
  const found = new Set<string>();
  let frontier = new Set(rootIds);
  while (frontier.size) {
    const next = new Set<string>();
    for (const d of all) if (d.parentId && frontier.has(d.parentId) && !found.has(d.id) && !rootIds.includes(d.id)) next.add(d.id);
    next.forEach((id) => found.add(id));
    frontier = next;
  }
  return [...found];
}

async function docsByIds(ids: string[], exclude?: string) {
  const want = ids.filter((id) => id !== exclude);
  if (!want.length) return [];
  const rows = await db.select({ id: docs.id, title: docs.title, icon: docs.icon }).from(docs).where(inArray(docs.id, want));
  return rows.sort((a, b) => a.title.localeCompare(b.title));
}

async function productDocs(productId: string, exclude?: string) {
  const rows = await db
    .select({ id: docs.id, title: docs.title, icon: docs.icon })
    .from(docs)
    .where(eq(docs.productId, productId));
  return rows.filter((d) => d.id !== exclude).sort((a, b) => a.title.localeCompare(b.title));
}

async function productGroup(productId: string | null, exclude?: string): Promise<RelatedGroup[]> {
  if (!productId) return [];
  const [p] = await db.select({ name: products.name }).from(products).where(eq(products.id, productId));
  if (!p) return [];
  return [{ label: `${p.name} docs`, href: `/products/${productId}?tab=docs`, docs: await productDocs(productId, exclude) }];
}

/**
 * The docs that belong with the page at `pathname`: pages it links to, pages its tasks
 * link, and the docs of the product it sits under. Empty groups are dropped.
 */
export async function relatedDocsFor(pathname: string): Promise<RelatedGroup[]> {
  const [, section, id] = pathname.split("/");
  if (!id || !isId(id)) return [];
  let groups: RelatedGroup[] = [];

  if (section === "docs") {
    const [d] = await db.select().from(docs).where(eq(docs.id, id));
    if (!d) return [];
    const [refs, kids, parent] = await Promise.all([
      docsByIds(docLinksIn(d.content), id),
      db.select({ id: docs.id, title: docs.title, icon: docs.icon }).from(docs).where(eq(docs.parentId, id)),
      d.parentId ? docsByIds([d.parentId]) : Promise.resolve([]),
    ]);
    groups = [
      { label: "Referenced in this page", docs: refs },
      { label: "Parent page", docs: parent },
      { label: "Sub-pages", docs: kids },
      ...(await productGroup(d.productId, id)),
    ];
  } else if (section === "products") {
    const [p] = await db.select().from(products).where(eq(products.id, id));
    if (!p) return [];
    groups = [
      { label: "Referenced on this product", docs: await docsByIds(docLinksIn(p.description, p.sprintPlan)) },
      ...(await productGroup(id)),
    ];
  } else if (section === "projects") {
    const [p] = await db.select().from(projects).where(eq(projects.id, id));
    if (!p) return [];
    const taskDocs = await db
      .selectDistinct({ id: tasks.linkedDocId })
      .from(tasks)
      .where(and(eq(tasks.projectId, id), isNotNull(tasks.linkedDocId)));
    groups = [
      { label: "Referenced in this project", docs: await docsByIds(docLinksIn(p.description, p.plan)) },
      { label: "Linked from its tasks", docs: await docsByIds(taskDocs.map((t) => t.id!)) },
      ...(await productGroup(p.productId)),
    ];
  } else if (section === "tasks") {
    const [t] = await db
      .select({ description: tasks.description, linkedDocId: tasks.linkedDocId, productId: projects.productId })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(eq(tasks.id, id));
    if (!t) return [];
    groups = [
      { label: "Linked to this task", docs: await docsByIds(t.linkedDocId ? [t.linkedDocId] : []) },
      { label: "Referenced in this task", docs: await docsByIds(docLinksIn(t.description)) },
      ...(await productGroup(t.productId)),
    ];
  }

  // a page shown in an earlier group isn't repeated further down
  const seen = new Set<string>();
  return groups
    .map((g) => ({ ...g, docs: g.docs.filter((d) => !seen.has(d.id) && (seen.add(d.id), true)) }))
    .filter((g) => g.docs.length);
}
