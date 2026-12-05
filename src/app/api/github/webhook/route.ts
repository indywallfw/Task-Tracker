import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { comments, db, githubCommits, projects, tasks } from "@/db";
import { patchTask } from "@/lib/task-service";

/**
 * GitHub webhook (push and pull_request events), signed with GITHUB_WEBHOOK_SECRET.
 * Task references in commit messages, PR titles, bodies and branch names (e.g. IWFE-6, or an
 * old one like IW-6) link the work to the task:
 * - a commit adds a comment with its link
 * - a PR opened or marked ready moves the task to In review
 * - a merged PR moves it to Done
 */
const REF = /\b([A-Z][A-Z0-9]{1,5})-(\d+)\b/g;

function verified(body: string, signature: string | null) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret || !signature?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function findTasks(...texts: (string | null | undefined)[]) {
  const refs = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").toUpperCase().matchAll(REF)) refs.add(`${m[1]}-${Number(m[2])}`);
  const found = new Map<string, { id: string; status: string }>();
  for (const ref of refs) {
    const [key, n] = ref.split("-");
    const [t] = await db
      .select({ id: tasks.id, status: tasks.status })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(eq(projects.key, key), eq(tasks.number, Number(n))));
    const hit =
      t ??
      (await db.select({ id: tasks.id, status: tasks.status }).from(tasks).where(sql`${tasks.aliases} @> array[${ref}]::text[]`))[0];
    if (hit) found.set(hit.id, hit);
  }
  return [...found.values()];
}

const note = (taskId: string, body: string) => db.insert(comments).values({ taskId, authorId: null, body: body.slice(0, 10000) });

export async function POST(request: Request) {
  const body = await request.text();
  if (!verified(body, request.headers.get("x-hub-signature-256"))) {
    return Response.json({ error: "Bad signature" }, { status: 401 });
  }
  const event = request.headers.get("x-github-event");
  const payload = JSON.parse(body);
  const repo: string = payload.repository?.full_name ?? "";
  let touched = 0;

  if (event === "push") {
    for (const c of payload.commits ?? []) {
      const first = String(c.message ?? "").split("\n")[0];
      for (const t of await findTasks(c.message)) {
        // the same commit arrives again when it's pushed or merged into another branch; it's
        // remembered per task (even if its comment is deleted) and only ever posted once
        const fresh = await db
          .insert(githubCommits)
          .values({ taskId: t.id, sha: String(c.id).slice(0, 7) })
          .onConflictDoNothing()
          .returning({ sha: githubCommits.sha });
        if (!fresh.length) continue;
        await note(t.id, `GitHub: commit ${String(c.id).slice(0, 7)} in ${repo}: ${first}\n${c.url}`);
        touched++;
      }
    }
  } else if (event === "pull_request") {
    const pr = payload.pull_request ?? {};
    const action: string = payload.action ?? "";
    const found = await findTasks(pr.title, pr.body, pr.head?.ref);
    for (const t of found) {
      if (action === "closed" && pr.merged) {
        // a parent with open sub-tasks stays open; the note below still records the merge
        if (t.status !== "done") await patchTask(t.id, { status: "done" }).catch(() => null);
        await note(t.id, `GitHub: PR #${pr.number} merged in ${repo}: ${pr.title}\n${pr.html_url}`);
        touched++;
      } else if ((action === "opened" || action === "reopened" || action === "ready_for_review") && !pr.draft) {
        if (t.status !== "done" && t.status !== "stale" && t.status !== "in_review") await patchTask(t.id, { status: "in_review" });
        await note(t.id, `GitHub: PR #${pr.number} ${action === "ready_for_review" ? "ready for review" : action} in ${repo}: ${pr.title}\n${pr.html_url}`);
        touched++;
      }
    }
  }
  return Response.json({ ok: true, event, touched });
}
