"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { findTasks, postMessage } from "@/actions/chat";
import type { TaskSuggestion } from "@/lib/chat";

const STATUS_DOT: Record<string, string> = {
  backlog: "bg-stone-300",
  todo: "bg-sky-400",
  in_progress: "bg-amber-400",
  in_review: "bg-violet-400",
  done: "bg-emerald-500",
};

type Option = { id: string; insert: string; label: React.ReactNode };

/**
 * The message box: Enter sends, Shift+Enter adds a line. Typing "@" offers teammates; a task key
 * ("IWQA", "iwqa-3") or "#" and words from a title offers tasks, with their titles to pick from.
 */
export function Composer({
  channelId,
  parentId,
  people,
  placeholder,
  autoFocus,
}: {
  channelId: string;
  parentId?: string;
  people: { id: string; name: string }[];
  placeholder: string;
  autoFocus?: boolean;
}) {
  const [state, action, pending] = useActionState(postMessage, undefined);
  const [text, setText] = useState("");
  const [pick, setPick] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (state?.ok) {
      setText(""); // eslint-disable-line react-hooks/set-state-in-effect -- clears the box after a send
      box.current?.focus();
    }
  }, [state]);

  // grow with the text, up to about eight lines
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  // "@ra" just before the caret → suggest Ravi
  const caret = box.current?.selectionStart ?? text.length;
  const word = /(^|\s)@([\p{L}\p{N}._-]*)$/u.exec(text.slice(0, caret));
  const query = word?.[2].toLowerCase() ?? null;
  // "IWQA-3", "iwqa-3" or "#firewall ipv6" just before the caret → suggest tasks
  const taskQuery =
    query === null
      ? (/(?:^|\s)(#[\p{L}\p{N}][^#\n]{0,40}|[A-Z][A-Z0-9]{1,9}(?:-\d{0,6})?|[A-Za-z][A-Za-z0-9]{1,9}-\d{0,6})$/u.exec(text.slice(0, caret))?.[1] ?? null)
      : null;
  const [found, setFound] = useState<{ q: string; items: TaskSuggestion[] }>({ q: "", items: [] });
  useEffect(() => {
    if (!taskQuery) return;
    let live = true;
    const t = setTimeout(() => {
      findTasks(taskQuery)
        .then((items) => live && setFound({ q: taskQuery, items }))
        .catch(() => {});
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [taskQuery]);

  const options: Option[] =
    query !== null
      ? [
          ...people
            .filter((p) => p.name.toLowerCase().split(" ").some((w) => w.startsWith(query)))
            .map((p) => ({ id: p.id, label: p.name, insert: `@${p.name.split(" ")[0]}` })),
          ...("here".startsWith(query) ? [{ id: "here", label: "here (everyone)", insert: "@here" }] : []),
        ].slice(0, 6)
      : taskQuery && found.q === taskQuery
        ? found.items.map((t) => ({
            id: t.key,
            insert: t.key,
            label: (
              <span className="flex min-w-0 items-center gap-2">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[t.status] ?? "bg-stone-300"}`} />
                <span className="shrink-0 font-mono text-xs text-stone-800">{t.key}</span>
                <span className={`truncate ${t.status === "done" ? "text-stone-400 line-through" : "text-stone-600"}`}>{t.title}</span>
              </span>
            ),
          }))
        : [];

  function choose(insert: string) {
    // swap the word being typed (the @mention or the task text) for the pick
    const head = text.slice(0, caret);
    const typed = query !== null ? (/@[\p{L}\p{N}._-]*$/u.exec(head)?.[0].length ?? 0) : (taskQuery?.length ?? 0);
    const before = `${head.slice(0, head.length - typed)}${insert} `;
    const next = before + text.slice(caret);
    setText(next);
    setPick(0);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(before.length, before.length);
    });
  }

  return (
    <form ref={form} action={action} className="relative">
      <input type="hidden" name="channelId" value={channelId} />
      {parentId && <input type="hidden" name="parentId" value={parentId} />}
      {options.length > 0 && (
        <ul className={`absolute bottom-full left-0 mb-1 ${query === null ? "w-[26rem]" : "w-64"} max-w-full overflow-hidden rounded-md border border-stone-200 bg-white py-1 text-sm shadow-lg`} role="listbox">
          {options.map((o, i) => (
            <li key={o.id}>
              <button
                type="button"
                onMouseDown={(e) => (e.preventDefault(), choose(o.insert))}
                className={`block w-full px-3 py-1.5 text-left ${i === pick ? "bg-stone-100" : ""}`}
                role="option"
                aria-selected={i === pick}
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2 rounded-lg border border-stone-300 bg-white px-2 py-1.5 focus-within:border-stone-400">
        <textarea
          ref={box}
          name="body"
          rows={1}
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => (setText(e.target.value), setPick(0))}
          onKeyDown={(e) => {
            if (options.length) {
              if (e.key === "ArrowDown") return (e.preventDefault(), setPick((pick + 1) % options.length));
              if (e.key === "ArrowUp") return (e.preventDefault(), setPick((pick - 1 + options.length) % options.length));
              if (e.key === "Enter" || e.key === "Tab") return (e.preventDefault(), choose(options[pick].insert));
            }
            // Enter sends on a keyboard; on phones the return key adds a line and the button sends
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
              e.preventDefault();
              if (text.trim() && !pending) form.current?.requestSubmit();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          maxLength={8000}
          className="max-h-[200px] min-w-0 flex-1 resize-none bg-transparent py-1 text-sm outline-none"
        />
        <button className="btn shrink-0 px-3 py-1 text-sm" disabled={pending || !text.trim()} aria-label="Send">
          Send
        </button>
      </div>
      {state?.error && <p className="mt-1 text-xs text-red-700">{state.error}</p>}
    </form>
  );
}
