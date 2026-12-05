import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { requireUser } from "@/lib/auth";
import { dmWith } from "@/lib/chat";

/** Opens your direct message with someone in the docked column, starting it the first time. */
export default async function PanelOpenDirectMessage({ params }: PageProps<"/panel/chat/dm/[userId]">) {
  const user = await requireUser();
  const { userId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(userId) || userId === user.id) notFound();
  const [other] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
  if (!other) notFound();
  redirect(`/panel/chat/${await dmWith(user.id, other.id)}`);
}
