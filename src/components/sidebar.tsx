"use client";

import Link from "next/link";
import { AppMark } from "./id-mark";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { logout } from "@/actions/auth";
import { createDoc } from "@/actions/docs";
import { createProductDoc } from "@/actions/products";
import type { CurrentUser } from "@/lib/auth";
import type { DocNode } from "@/lib/data";

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`group block truncate rounded-md px-2 py-2 text-sm md:py-1.5 ${
        active ? "bg-brand font-medium text-on-brand" : "text-stone-600 hover:bg-stone-200/50"
      }`}
    >
      {children}
    </Link>
  );
}

/**
 * Open/closed state of a sidebar panel, remembered in this browser. Read after mount so the
 * server render (which can't see it) and the first client render match.
 */
const STORE = "sidebar-open";
function readStore(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}");
  } catch {
    return {};
  }
}
const CHANGED = "sidebar-open-change";
const subscribe = (cb: () => void) => {
  window.addEventListener(CHANGED, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGED, cb);
    window.removeEventListener("storage", cb);
  };
};
const snapshot = () => {
  try {
    return localStorage.getItem(STORE) ?? "{}";
  } catch {
    return "{}";
  }
};
function usePanel(key: string, defaultOpen: boolean) {
  // the server render can't see this browser's choices, so it uses the defaults
  const raw = useSyncExternalStore(subscribe, snapshot, () => "{}");
  let saved: boolean | undefined;
  try {
    saved = JSON.parse(raw)[key];
  } catch {}
  const open = saved ?? defaultOpen;
  const toggle = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...readStore(), [key]: !open }));
    } catch {}
    window.dispatchEvent(new Event(CHANGED));
  };
  return [open, toggle] as const;
}

function Chevron({ open, onClick, label, className = "" }: { open: boolean; onClick: () => void; label: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-5 shrink-0 text-xs text-stone-400 hover:text-stone-800 ${className}`}
      aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
      aria-expanded={open}
    >
      {open ? "▾" : "▸"}
    </button>
  );
}

/** A top-level sidebar section (Products, Other projects, Other docs) with a collapse chevron. */
function Section({
  id,
  href,
  title,
  action,
  defaultOpen = true,
  children,
}: {
  id: string;
  href: string;
  title: React.ReactNode;
  action?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, toggle] = usePanel(`section:${id}`, defaultOpen);
  return (
    <div>
      <div className="flex items-center justify-between pb-1 pr-2">
        <div className="flex min-w-0 items-center">
          <Chevron open={open} onClick={toggle} label={String(title)} />
          <Link href={href} className="label mb-0 hover:text-stone-800">
            {title}
          </Link>
        </div>
        {action}
      </div>
      {open && children}
    </div>
  );
}

function DocItem({ node, depth }: { node: DocNode; depth: number }) {
  const path = usePathname();
  const active = path === `/docs/${node.id}`;
  const [open, setOpen] = usePanel(`doc:${node.id}`, false);
  return (
    <li>
      <div
        className={`group flex items-center rounded-md pr-1 text-sm ${
          active ? "bg-brand-soft font-medium" : "hover:bg-stone-200/50"
        }`}
        style={{ paddingLeft: depth * 12 }}
      >
        <button
          type="button"
          onClick={setOpen}
          className={`w-5 shrink-0 text-xs text-stone-400 ${node.children.length ? "" : "invisible"}`}
          aria-label={open ? "Collapse" : "Expand"}
        >
          {open ? "▾" : "▸"}
        </button>
        <Link href={`/docs/${node.id}`} className="min-w-0 flex-1 truncate py-1.5 text-stone-700 md:py-1">
          {node.icon ? `${node.icon} ` : ""}
          {node.title || "Untitled"}
        </Link>
        <form action={createDoc} className="md:hidden md:group-hover:block">
          <input type="hidden" name="parentId" value={node.id} />
          <button className="px-2 py-1 text-stone-400 hover:text-stone-800 md:px-1 md:py-0" title="Add sub-page">
            +
          </button>
        </form>
      </div>
      {open && node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <DocItem key={c.id} node={c} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ProjectLink({ project }: { project: { id: string; name: string; key: string } }) {
  return (
    <NavLink href={`/projects/${project.id}`}>
      <span className="mr-1.5 font-mono text-xs text-stone-400 group-aria-[current=page]:text-on-brand/75">{project.key}</span>
      {project.name}
    </NavLink>
  );
}

/** A product's sub-section (Projects, Sprints, pipeline, Docs): its heading toggles it. */
function SubPanel({
  id,
  href,
  title,
  action,
  defaultOpen = true,
  children,
}: {
  id: string;
  href: string;
  title: React.ReactNode;
  action?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, toggle] = usePanel(id, defaultOpen);
  return (
    <div>
      <div className="flex items-center justify-between pt-1.5 text-[11px] font-medium uppercase tracking-wide text-stone-400">
        <div className="flex min-w-0 items-center">
          <Chevron open={open} onClick={toggle} label={String(title)} className="text-[10px]" />
          <Link href={href} className="truncate hover:text-stone-700">
            {title}
          </Link>
        </div>
        {action}
      </div>
      {open && <div className="space-y-0.5">{children}</div>}
    </div>
  );
}

function ProductItem({
  product: prod,
  projects,
  pipeline,
  docs,
}: {
  product: { id: string; name: string; pipelineClosed: boolean };
  projects: { id: string; name: string; key: string; sprintTracker: boolean }[];
  pipeline?: { version: string; name: string; kind: string; percent: number };
  docs: DocNode[];
}) {
  const [open, toggle] = usePanel(`product:${prod.id}`, true);
  const pipelineHref = `/products/${prod.id}?tab=pipeline`;
  return (
    <div>
      <div className="flex items-center">
        <Chevron open={open} onClick={toggle} label={prod.name} />
        <div className="min-w-0 flex-1">
          <NavLink href={`/products/${prod.id}`}>{prod.name}</NavLink>
        </div>
      </div>
      {open && (
        <div className="ml-3 space-y-0.5 border-l border-stone-200 pl-1">
          <SubPanel id={`product:${prod.id}:projects`} href={`/products/${prod.id}?tab=projects`} title="Projects">
            {projects
              .filter((p) => !p.sprintTracker)
              .map((p) => (
                <ProjectLink key={p.id} project={p} />
              ))}
          </SubPanel>
          <SubPanel id={`product:${prod.id}:sprints`} href={`/products/${prod.id}?tab=sprints`} title="Sprints" defaultOpen={false}>
            <NavLink href={`/products/${prod.id}?tab=sprints`}>🏃 Sprint planning</NavLink>
            {projects
              .filter((p) => p.sprintTracker)
              .map((p) => (
                <ProjectLink key={p.id} project={p} />
              ))}
          </SubPanel>
          {!prod.pipelineClosed && (
            <SubPanel
              id={`product:${prod.id}:pipeline`}
              href={pipelineHref}
              title={!pipeline || pipeline.kind === "update" ? "Update pipeline" : "Launch Readiness Pipeline"}
            >
              <NavLink href={pipelineHref}>
                {pipeline ? (
                  <>
                    🚀 {pipeline.version}
                    {pipeline.name ? ` ${pipeline.name}` : ""}
                    <span className="ml-1.5 text-xs text-stone-400">{pipeline.percent}%</span>
                  </>
                ) : (
                  <span className="text-stone-400">🚀 Start the next update</span>
                )}
              </NavLink>
            </SubPanel>
          )}
          <SubPanel
            id={`product:${prod.id}:docs`}
            href={`/products/${prod.id}?tab=docs`}
            title="Docs"
            defaultOpen={false}
            action={
              <form action={createProductDoc}>
                <input type="hidden" name="productId" value={prod.id} />
                <button className="px-1 text-sm font-normal text-stone-400 hover:text-stone-800" title={`New page in ${prod.name}`}>
                  +
                </button>
              </form>
            }
          >
            <ul>
              {docs.map((n) => (
                <DocItem key={n.id} node={n} depth={0} />
              ))}
            </ul>
          </SubPanel>
        </div>
      )}
    </div>
  );
}

export function Sidebar({
  user,
  projects,
  products,
  docTree,
  pipelines,
  chatUnread = 0,
}: {
  user: CurrentUser;
  projects: { id: string; name: string; key: string; productId: string | null; sprintTracker: boolean }[];
  products: { id: string; name: string; pipelineClosed: boolean }[];
  docTree: DocNode[];
  pipelines: { productId: string; version: string; name: string; kind: string; percent: number }[];
  chatUnread?: number;
}) {
  const productIds = new Set(products.map((p) => p.id));
  // projects of an archived product are listed with the loose ones so they stay reachable
  const looseProjects = projects.filter((p) => !p.productId || !productIds.has(p.productId));
  // top-level pages linked to a product are listed under it; sub-pages stay with their parent
  const looseDocs = docTree.filter((d) => !d.productId || !productIds.has(d.productId));
  // every page linked to a product shows under it, nested under its parent when that is linked too
  const allDocs: DocNode[] = [];
  const walk = (nodes: DocNode[]) => nodes.forEach((n) => (allDocs.push(n), walk(n.children)));
  walk(docTree);
  const docById = new Map(allDocs.map((d) => [d.id, d]));
  const productDocRoots = (productId: string) =>
    allDocs.filter((d) => d.productId === productId && docById.get(d.parentId ?? "")?.productId !== productId);
  // On phones the sidebar is a drawer behind the ☰ button; on md+ it is always shown.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-stone-200 bg-stone-100/95 px-2 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded-md text-xl text-stone-700 hover:bg-stone-200/60"
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="app-sidebar"
        >
          ☰
        </button>
        <Link href="/" className="flex flex-1 items-center gap-2 text-sm font-semibold">
          <AppMark size={24} />
          IndypenDance
        </Link>
        <Link
          href="/search"
          className="flex h-11 w-11 items-center justify-center rounded-md text-stone-600 hover:bg-stone-200/60"
          aria-label="Search"
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden>
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="m13 13 4 4" strokeLinecap="round" />
          </svg>
        </Link>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setOpen(false)} aria-hidden />
      )}

    <aside
      id="app-sidebar"
      className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-stone-200 bg-stone-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-screen md:w-64 md:max-w-none md:translate-x-0 md:bg-stone-100/60 md:p-0 md:transition-none ${
        open ? "translate-x-0 shadow-xl" : "-translate-x-full"
      }`}
      // close the drawer when a link inside it is followed
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a")) setOpen(false);
      }}
    >
      <div className="flex items-start justify-between px-4 py-4">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          <AppMark size={32} />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">IndypenDance</span>
            <span className="block truncate text-xs text-stone-500">{user.name}</span>
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="-m-2 flex h-10 w-10 items-center justify-center rounded-md text-lg text-stone-500 hover:bg-stone-200/60 md:hidden"
          aria-label="Close menu"
        >
          ✕
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-2 pb-4">
        <div className="space-y-0.5">
          <NavLink href="/">My work</NavLink>
          <NavLink href="/chat">
            <span className="flex items-center justify-between gap-2">
              Chat
              {chatUnread > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-medium leading-5 text-white">{chatUnread}</span>}
            </span>
          </NavLink>
          <NavLink href="/todos">To-dos</NavLink>
          <NavLink href="/calendar">Calendar</NavLink>
          <NavLink href="/leads">Leads</NavLink>
          <NavLink href="/search">Search</NavLink>
        </div>

        <Section id="products" href="/products" title="Products">
          <div className="space-y-0.5">
            {products.map((prod) => (
              <ProductItem
                key={prod.id}
                product={prod}
                projects={projects.filter((p) => p.productId === prod.id)}
                pipeline={pipelines.find((x) => x.productId === prod.id)}
                docs={productDocRoots(prod.id)}
              />
            ))}
            {products.length === 0 && (
              <Link href="/products" className="block px-2 py-1 text-sm text-stone-400 hover:text-stone-700">
                + Create a product
              </Link>
            )}
          </div>
        </Section>

        <Section id="projects" href="/projects" title={products.length ? "Other projects" : "Projects"}>
          <div className="space-y-0.5">
            {looseProjects.map((p) => (
              <ProjectLink key={p.id} project={p} />
            ))}
            {projects.length === 0 && (
              <Link href="/projects" className="block px-2 py-1 text-sm text-stone-400 hover:text-stone-700">
                + Create a project
              </Link>
            )}
          </div>
        </Section>

        <Section
          id="docs"
          href="/docs"
          title={products.length ? "Other docs" : "Docs"}
          defaultOpen={false}
          action={
            <form action={createDoc}>
              <button className="px-1 text-stone-400 hover:text-stone-800" title="New page">
                +
              </button>
            </form>
          }
        >
          <ul>
            {looseDocs.map((n) => (
              <DocItem key={n.id} node={n} depth={0} />
            ))}
          </ul>
        </Section>

      </nav>

      <div className="flex items-center justify-between gap-2 border-t border-stone-200 px-2 py-2">
        <div className="flex-1">
          <NavLink href="/settings">⚙ Settings</NavLink>
        </div>
        <form action={logout}>
          <button className="rounded-md px-2 py-2 text-sm text-stone-500 hover:bg-stone-200/50 hover:text-stone-900 md:py-1.5">
            Sign out
          </button>
        </form>
      </div>
    </aside>
    </>
  );
}
