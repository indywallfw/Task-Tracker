"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { getRelatedDocs } from "@/actions/docs";
import type { DocNode } from "@/lib/data";
import type { RelatedGroup } from "@/lib/related-docs";

type Flat = { id: string; title: string; icon: string | null; productId: string | null; depth: number };

function flatten(nodes: DocNode[], depth = 0, out: Flat[] = []) {
  for (const n of nodes) {
    out.push({ id: n.id, title: n.title, icon: n.icon, productId: n.productId, depth });
    flatten(n.children, depth + 1, out);
  }
  return out;
}

/**
 * A Docs button on every page. It opens a side panel with the docs that belong to the
 * current page (pages it links to, its product's docs, sub-pages) and every doc, searchable.
 */
export function DocsPanel({ docTree, products }: { docTree: DocNode[]; products: { id: string; name: string }[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // results are kept with the page they were loaded for, so a stale list never shows
  const [loaded, setLoaded] = useState<{ path: string; groups: RelatedGroup[] } | null>(null);
  const related = loaded?.path === pathname ? loaded.groups : null;
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!open) return;
    let live = true;
    getRelatedDocs(pathname)
      .then((groups) => live && setLoaded({ path: pathname, groups }))
      .catch(() => live && setLoaded({ path: pathname, groups: [] }));
    return () => {
      live = false;
    };
  }, [open, pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      // Alt+D opens and closes the panel
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const all = useMemo(() => flatten(docTree), [docTree]);
  const sections = useMemo(() => {
    const term = q.trim().toLowerCase();
    const match = (d: Flat) => !term || d.title.toLowerCase().includes(term);
    const productIds = new Set(products.map((p) => p.id));
    const groups = products.map((p) => ({ label: p.name, docs: all.filter((d) => d.productId === p.id && match(d)) }));
    groups.push({ label: "Other docs", docs: all.filter((d) => (!d.productId || !productIds.has(d.productId)) && match(d)) });
    return groups.filter((g) => g.docs.length);
  }, [all, products, q]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-[calc(1rem+var(--dock-w,0px))] z-30 items-center ${pathname.startsWith("/chat") ? "hidden" : "flex"} gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 shadow-md hover:bg-stone-50`}
        aria-expanded={open}
        aria-controls="docs-panel"
        title="Docs for this page (Alt+D)"
      >
        📄 Docs
      </button>

      {open && <div className="fixed inset-0 z-40 bg-stone-900/20" onClick={() => setOpen(false)} aria-hidden />}
      <aside
        id="docs-panel"
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-col border-l border-stone-200 bg-white shadow-xl transition-transform ${
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        }`}
        aria-label="Docs"
        aria-hidden={!open}
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
          <h2 className="font-medium">Docs</h2>
          <button type="button" onClick={() => setOpen(false)} className="rounded px-2 py-1 text-stone-500 hover:bg-stone-100" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <section>
            <div className="label">For this page</div>
            {related === null ? (
              <p className="text-sm text-stone-400">Loading…</p>
            ) : related.length === 0 ? (
              <p className="text-sm text-stone-400">Nothing linked to this page. Pick from all docs below.</p>
            ) : (
              <div className="space-y-3">
                {related.map((g) => (
                  <div key={g.label}>
                    <div className="mb-0.5 text-xs text-stone-500">
                      {g.href ? (
                        <Link href={g.href} onClick={() => setOpen(false)} className="hover:underline">
                          {g.label}
                        </Link>
                      ) : (
                        g.label
                      )}
                    </div>
                    <ul>
                      {g.docs.map((d) => (
                        <DocRow key={d.id} id={d.id} title={d.title} icon={d.icon} onPick={() => setOpen(false)} />
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="label">All docs</div>
            <input
              className="input mb-3"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find a doc…"
              aria-label="Find a doc"
            />
            {sections.length === 0 && <p className="text-sm text-stone-400">No docs match.</p>}
            <div className="space-y-3">
              {sections.map((g) => (
                <div key={g.label}>
                  <div className="mb-0.5 text-xs text-stone-500">{g.label}</div>
                  <ul>
                    {g.docs.map((d) => (
                      <DocRow
                        key={d.id}
                        id={d.id}
                        title={d.title}
                        icon={d.icon}
                        indent={q.trim() ? 0 : d.depth}
                        onPick={() => setOpen(false)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </div>
      </aside>
    </>
  );
}

function DocRow({ id, title, icon, indent = 0, onPick }: { id: string; title: string; icon: string | null; indent?: number; onPick: () => void }) {
  const active = usePathname() === `/docs/${id}`;
  return (
    <li>
      <Link
        href={`/docs/${id}`}
        onClick={onPick}
        className={`block truncate rounded-md px-2 py-2 text-sm md:py-1 ${active ? "bg-brand-soft font-medium" : "text-stone-700 hover:bg-stone-100"}`}
        style={{ paddingLeft: 8 + indent * 14 }}
      >
        {icon ?? "📄"} {title || "Untitled"}
      </Link>
    </li>
  );
}
