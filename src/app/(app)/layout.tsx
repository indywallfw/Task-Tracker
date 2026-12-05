import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { getActiveProjects, getDocTree } from "@/lib/data";
import { getActiveProducts } from "@/lib/products";
import { getPipelines } from "@/lib/releases";
import { chatCounts } from "@/lib/chat";
import { getPulse } from "@/lib/my-work";
import { todayISO } from "@/lib/constants";
import { TopStrip } from "@/components/top-strip";
import { Sidebar } from "@/components/sidebar";
import { DocsPanel } from "@/components/docs-panel";
import { ChatDock } from "@/components/chat/chat-dock";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const collapsed = (await cookies()).get("sidebar")?.value === "collapsed";
  const [projects, products, docTree, pipelines, pulse, chat] = await Promise.all([
    getActiveProjects(),
    getActiveProducts(),
    getDocTree(),
    getPipelines(),
    getPulse(user.id, todayISO()),
    chatCounts(user),
  ]);

  return (
    <div className="min-h-screen md:flex">
      <Sidebar collapsed={collapsed} user={user} projects={projects} products={products} docTree={docTree} pipelines={pipelines} />
      <main className="min-w-0 flex-1">
        <TopStrip pulse={pulse} chat={chat} />
        <div className="md:flex">
          <div className="min-w-0 flex-1">{children}</div>
          <ChatDock />
        </div>
      </main>
      <DocsPanel docTree={docTree} products={products} />
    </div>
  );
}
