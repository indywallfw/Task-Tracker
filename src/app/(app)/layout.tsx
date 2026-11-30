import { requireUser } from "@/lib/auth";
import { getActiveProjects, getDocTree } from "@/lib/data";
import { getActiveProducts } from "@/lib/products";
import { getPipelines } from "@/lib/releases";
import { Sidebar } from "@/components/sidebar";
import { DocsPanel } from "@/components/docs-panel";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const [projects, products, docTree, pipelines] = await Promise.all([
    getActiveProjects(),
    getActiveProducts(),
    getDocTree(),
    getPipelines(),
  ]);

  return (
    <div className="min-h-screen md:flex">
      <Sidebar user={user} projects={projects} products={products} docTree={docTree} pipelines={pipelines} />
      <main className="min-w-0 flex-1">{children}</main>
      <DocsPanel docTree={docTree} products={products} />
    </div>
  );
}
