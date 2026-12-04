"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { postMessage } from "@/actions/chat";

/**
 * The message box: Enter sends, Shift+Enter adds a line. Typing "@" offers teammates.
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
  const options =
    query === null
      ? []
      : [
          ...people.filter((p) => p.name.toLowerCase().split(" ").some((w) => w.startsWith(query))).map((p) => ({ label: p.name, insert: p.name.split(" ")[0] })),
          ...("here".startsWith(query) ? [{ label: "here (everyone)", insert: "here" }] : []),
        ].slice(0, 6);

  function choose(insert: string) {
    const before = text.slice(0, caret).replace(/@[\p{L}\p{N}._-]*$/u, `@${insert} `);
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
        <ul className="absolute bottom-full left-0 mb-1 w-64 overflow-hidden rounded-md border border-stone-200 bg-white py-1 text-sm shadow-lg" role="listbox">
          {options.map((o, i) => (
            <li key={o.label}>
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
