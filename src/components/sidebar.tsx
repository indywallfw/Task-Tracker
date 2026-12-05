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

const ICONS: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  todo: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  calendar: "M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  leads: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  products: "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  panel: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16",
};

function Icon({ name, className = "h-[18px] w-[18px]" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** A link in the collapsed menu: just its icon, with the name on hover. */
function RailLink({ href, icon, label }: { href: string; icon: string; label: string }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      className={`flex h-9 w-9 items-center justify-center rounded-md ${active ? "bg-brand text-on-brand" : "text-stone-600 hover:bg-stone-200/60 hover:text-stone-900"}`}
    >
      <Icon name={icon} />
    </Link>
  );
}

/** The menu's collapsed state on desktop, kept in a cookie so the server draws it the same way. */
function saveCollapsed(collapsed: boolean) {
  document.cookie = `sidebar=${collapsed ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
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
  collapsed: startCollapsed = false,
}: {
  collapsed?: boolean;
  user: CurrentUser;
  projects: { id: string; name: string; key: string; productId: string | null; sprintTracker: boolean }[];
  products: { id: string; name: string; pipelineClosed: boolean }[];
  docTree: DocNode[];
  pipelines: { productId: string; version: string; name: string; kind: string; percent: number }[];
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
  // On desktop the menu can fold down to a rail of icons (the toggle at its top, or Ctrl+B / ⌘B).
  const [rail, setRail] = useState(startCollapsed);
  const toggleRail = () =>
    setRail((r) => {
      saveCollapsed(!r);
      return !r;
    });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "b" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true], .ProseMirror")) return; // Ctrl+B is bold there
      e.preventDefault();
      toggleRail();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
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

      {rail && (
        <aside className="sticky top-0 hidden h-screen w-14 shrink-0 flex-col items-center gap-1 border-r border-stone-200 bg-stone-100/60 py-3 md:flex" aria-label="Menu">
          <button
            type="button"
            onClick={toggleRail}
            className="mb-2 flex h-9 w-9 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200/60 hover:text-stone-900"
            aria-label="Expand menu"
            title="Expand menu (Ctrl+B)"
            aria-expanded={false}
          >
            <Icon name="panel" />
          </button>
          <Link href="/" className="mb-2" aria-label="IndypenDance home" title="IndypenDance">
            <AppMark size={28} />
          </Link>
          <RailLink href="/" icon="home" label="My work" />
          <RailLink href="/todos" icon="todo" label="To-dos" />
          <RailLink href="/calendar" icon="calendar" label="Calendar" />
          <RailLink href="/leads" icon="leads" label="Leads" />
          <RailLink href="/search" icon="search" label="Search" />
          <RailLink href="/products" icon="products" label="Products" />
          <span className="flex-1" />
          <RailLink href="/settings" icon="settings" label="Settings" />
        </aside>
      )}

    <aside
      id="app-sidebar"
      className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-stone-200 bg-stone-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-screen md:w-64 md:max-w-none md:translate-x-0 md:bg-stone-100/60 md:p-0 md:transition-none ${
        open ? "translate-x-0 shadow-xl" : "-translate-x-full"
      } ${rail ? "md:hidden" : ""}`}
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
        <button
          type="button"
          onClick={toggleRail}
          className="-mr-1 hidden h-8 w-8 shrink-0 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200/60 hover:text-stone-900 md:flex"
          aria-label="Collapse menu"
          title="Collapse menu (Ctrl+B)"
          aria-expanded
        >
          <Icon name="panel" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-2 pb-4">
        <div className="space-y-0.5">
          <NavLink href="/">My work</NavLink>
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
